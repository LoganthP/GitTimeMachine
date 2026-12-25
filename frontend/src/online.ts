/** The online version. Its server keeps nothing, so notes and uploaded files live in this browser, and a file is sent again to any copy of the server that lacks it. */
import { ApiError } from "./api";

type Raw = <T>(method: string, url: string, body?: unknown) => Promise<T>;
let asked: Promise<boolean> | null = null;
export const isOnline = (raw: Raw) => (asked ??= raw<{ online?: boolean }>("GET", "/config").then((c) => !!c.online, () => { asked = null; return false; }));

// ---------- notes, saved views, storyboards and capsules ----------
type Row = Record<string, unknown> & { id: string };
const key = (repo: string, kind: string) => `gtm.${kind}.${repo}`;
const read = (k: string): Row[] => { try { return JSON.parse(localStorage.getItem(k) ?? "[]") as Row[]; } catch { return []; } };
const write = (k: string, v: Row[]) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { throw new ApiError("Your browser has no room left for this, or does not let this site keep anything.", "Remove some saved items, or leave private browsing.", 0); } };
export const NOTES = /^\/repos\/([0-9a-f]+)\/(saved|capsules)(?:\/(\w+))?$/;
export async function notes<T>(raw: Raw, method: string, url: string, body?: unknown): Promise<T> {
  const [, repo, kind, id] = NOTES.exec(url)!, k = key(repo, kind);
  if (method === "GET") return read(k).sort((a, b) => (kind === "saved" ? Number(b.updated) - Number(a.updated) : Number(a.time) - Number(b.time))) as T;
  if (method === "DELETE") { write(k, read(k).filter((x) => x.id !== id)); return { removed: true } as T; }
  // The server checks it and adds what it knows about the commit. It does not keep it.
  const old = (body as { id?: string }).id, made = await raw<Row>("POST", url, { ...(body as object), id: undefined }), row = { ...made, id: old ?? made.id };
  write(k, [...read(k).filter((x) => x.id !== row.id), row]); return row as T;
}

// ---------- uploaded files ----------
interface Kept { id: string; name: string; file: Blob }
const store = <T,>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => new Promise<T>((ok, no) => {
  const o = indexedDB.open("gittimemachine", 1); o.onupgradeneeded = () => o.result.createObjectStore("files", { keyPath: "id" }); o.onerror = () => no(o.error);
  o.onsuccess = () => { const t = o.result.transaction("files", mode), r = f(t.objectStore("files")); t.oncomplete = () => { ok(r.result); o.result.close(); }; t.onabort = t.onerror = () => { no(t.error); o.result.close(); }; };
});
export async function forget(repo: string) { for (const k of ["saved", "capsules"]) try { localStorage.removeItem(key(repo, k)); } catch { /* nothing was kept */ } await store("readwrite", (s) => s.delete(repo)).catch(() => {}); }

const PIECE = 4 * 1024 * 1024;
interface Sent { job: string; id: string }
async function pieces(raw: Raw, file: Blob, name: string): Promise<Sent> {
  const n = Math.max(1, Math.ceil(file.size / PIECE)), k = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (n === 1) return raw<Sent>("POST", `/repos/upload?name=${encodeURIComponent(name)}`, file);
  let todo = Array.from({ length: n }, (_, i) => i);
  // Pieces can land on different copies of the server. The one that puts them together says which it lacks.
  for (let round = 0; ; round++) {
    const queue = [...todo]; await Promise.all(Array.from({ length: 3 }, async () => { for (let i; (i = queue.shift()) !== undefined; ) await raw("POST", `/repos/upload/part?key=${k}&n=${i}`, file.slice(i * PIECE, (i + 1) * PIECE)); }));
    try { return await raw<Sent>("POST", "/repos/upload/finish", { key: k, count: n, name }); }
    catch (e) { const m = (e as ApiError).missing; if (!m || round > 7) throw e; todo = m; }
  }
}
export async function sendFile(raw: Raw, file: File, max: number): Promise<Sent> {
  const small = await historyOnly(file); if (small.size > max) throw new ApiError(`${small === file ? "The file" : "The history in this ZIP"} is larger than the ${Math.round(max / 1048576)} MB that can be sent to the online version.`, "Clone the project from its address, or run GitTimeMachine on your own computer.", 413);
  const r = await pieces(raw, small, file.name); await store("readwrite", (s) => s.put({ id: r.id, name: file.name, file: small } satisfies Kept)).catch(() => {}); return r;
}
const going = new Map<string, Promise<unknown>>();
/** Sends the files behind an address again. True when there was one to send. */
export async function again(raw: Raw, url: string): Promise<boolean> {
  const ids = [...new Set([/^\/repos\/([0-9a-f]{16})/.exec(url)?.[1], ...[...url.matchAll(/[?&][ab]=([0-9a-f]{16})/g)].map((m) => m[1])])].filter((x): x is string => !!x); let any = false;
  for (const id of ids) {
    const f = await store<Kept | undefined>("readonly", (s) => s.get(id)).catch(() => undefined); if (!f) continue; any = true;
    if (!going.has(id)) going.set(id, pieces(raw, f.file, f.name).finally(() => going.delete(id)));
    await going.get(id);
  }
  return any;
}

// ---------- ZIP files ----------
/** A ZIP of a project folder can be huge while its history is small. This makes a ZIP of the .git folder alone, without unpacking anything. */
export async function historyOnly(file: File): Promise<Blob> {
  const at = async (a: number, n: number) => new DataView(await file.slice(a, a + n).arrayBuffer());
  if (file.size < 22 || (await at(0, 4)).getUint32(0, true) !== 0x04034b50) return file;
  const tail = Math.min(file.size, 65557), t = await at(file.size - tail, tail); let e = tail - 22; while (e >= 0 && t.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) return file; const count = t.getUint16(e + 10, true), size = t.getUint32(e + 12, true), start = t.getUint32(e + 16, true);
  if (count === 0xffff || start === 0xffffffff || start + size > file.size) return file;
  const d = await at(start, size), text = new TextDecoder(), all: { name: string; p: number; len: number; local: number; packed: number }[] = [];
  for (let p = 0; p + 46 <= size && d.getUint32(p, true) === 0x02014b50; ) { const n = d.getUint16(p + 28, true), len = 46 + n + d.getUint16(p + 30, true) + d.getUint16(p + 32, true); all.push({ name: text.decode(new Uint8Array(d.buffer, p + 46, n)), p, len, local: d.getUint32(p + 42, true), packed: d.getUint32(p + 20, true) }); p += len; }
  const files = all.filter((x) => !x.name.endsWith("/")).length, head = all.filter((x) => x.name === ".git/HEAD" || x.name.endsWith("/.git/HEAD")).sort((a, b) => a.name.split("/").length - b.name.split("/").length)[0];
  const bundle = head ? undefined : all.filter((x) => x.name.endsWith(".bundle")).sort((a, b) => a.name.split("/").length - b.name.split("/").length)[0];
  if (!head && !bundle) throw new ApiError(`This ZIP is a source snapshot: ${files} files and no .git folder, so it has no commits, authors, branches or deleted files to show.`, "If the project is on GitHub, clone its address instead. Otherwise zip the whole project folder again with its hidden .git folder, or create a bundle with: git bundle create project.bundle --all", 400);
  const root = head?.name.slice(0, -4) ?? "", want = bundle ? [bundle] : all.filter((x) => x.name.startsWith(root) && /^(HEAD|packed-refs|shallow|refs\/.*|objects\/.*)$/.test(x.name.slice(root.length)) && !x.name.endsWith("/"));
  if (want.some((x) => x.local === 0xffffffff || x.packed === 0xffffffff)) return file;
  const out: BlobPart[] = [], dir: Uint8Array<ArrayBuffer>[] = []; let pos = 0;
  for (const x of want) {
    // The sizes come from the directory; the entry itself may leave them out and add them after the data, which is not copied.
    const h = await at(x.local, 30), skip = 30 + h.getUint16(26, true) + h.getUint16(28, true), c = new Uint8Array(d.buffer.slice(x.p, x.p + x.len)), v = new DataView(c.buffer), n = v.getUint16(28, true);
    const l = new Uint8Array(30 + n), lv = new DataView(l.buffer); lv.setUint32(0, 0x04034b50, true); v.setUint16(8, v.getUint16(8, true) & ~8, true);
    for (let i = 0; i < 22; i++) l[4 + i] = c[6 + i]; lv.setUint16(26, n, true); l.set(c.subarray(46, 46 + n), 30);
    v.setUint32(42, pos, true); out.push(l, file.slice(x.local + skip, x.local + skip + x.packed)); dir.push(c); pos += l.length + x.packed;
  }
  const dl = dir.reduce((a, c) => a + c.length, 0), end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true); end.setUint16(8, want.length, true); end.setUint16(10, want.length, true); end.setUint32(12, dl, true); end.setUint32(16, pos, true);
  return new Blob([...out, ...dir, end.buffer]);
}
