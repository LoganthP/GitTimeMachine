/** Places for the architecture view: files on a circle for their links, or filling a disc by folder for the structure. No drawing. */
import type { FileCell } from "./api";
export interface Node { path: string; angle: number; dir: string; size: number; deg: number; state: string | null }
export interface Arc { dir: string; a: number; b: number; n: number }
export interface Dot { path: string; dir: string; a: number; r: number }
export const parentOf = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf("/")));
export const typeOf = (p: string) => { const n = p.slice(p.lastIndexOf("/") + 1), i = n.lastIndexOf("."); return i > 0 ? n.slice(i + 1).toLowerCase() : "no ending"; };
const TOP = "top folder";

/** Files stand on a circle, grouped by folder. In large trees each folder becomes one node. */
export function ringLayout(files: string[], changed: Map<string, string>, degree: Map<string, number>, limit = 420): { nodes: Node[]; arcs: Arc[]; key: (p: string) => string; folded: boolean } {
  const folded = files.length > limit, key = (p: string) => (folded ? parentOf(p) || "." : p), groups = new Map<string, Map<string, number>>();
  // When one folder holds nearly everything, its subfolders become the groups.
  const first = new Map<string, number>(); if (folded) for (const f of files) { const k = f.split("/")[0]; first.set(k, (first.get(k) ?? 0) + 1); } const wide = new Set([...first].filter((x) => x[1] > files.length * 0.45).map((x) => x[0]));
  for (const f of files) { const k = key(f), s = k.split("/"), g = folded ? (wide.has(s[0]) && s.length > 1 ? `${s[0]}/${s[1]}` : k === "." ? TOP : s[0]) : parentOf(f) || TOP; const m = groups.get(g) ?? new Map<string, number>(); m.set(k, (m.get(k) ?? 0) + 1); groups.set(g, m); }
  const order = [...groups].sort((a, b) => (a[0] < b[0] ? -1 : 1)), total = order.reduce((n, g) => n + g[1].size, 0), gap = Math.min(0.05, 1.6 / Math.max(1, order.length)), room = Math.PI * 2 - gap * order.length;
  const nodes: Node[] = [], arcs: Arc[] = []; let at = -Math.PI / 2;
  for (const [dir, m] of order) { const w = (m.size / Math.max(1, total)) * room, start = at; let i = 0; for (const [path, n] of [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1))) { nodes.push({ path, dir, angle: start + ((i + 0.5) / m.size) * w, size: n, deg: degree.get(path) ?? 0, state: changed.get(path) ?? null }); i++; } arcs.push({ dir, a: start, b: start + w, n: m.size }); at += w + gap; }
  return { nodes, arcs, key, folded };
}

/** Every folder takes a sector of the disc. Its files fill it row by row from the centre, subfolder after subfolder, one dot for each. */
export function discLayout(files: string[], base = ""): { dots: Dot[]; arcs: Arc[]; dot: number } {
  const pre = base ? `${base}/` : "", count = new Map<string, number>(); for (const f of files) { const s = f.slice(pre.length).split("/"), k = s.length > 1 ? pre + s[0] : base || TOP; count.set(k, (count.get(k) ?? 0) + 1); }
  // One folder that holds most of the files is opened, so that directions stay meaningful.
  const big = [...count].sort((a, b) => b[1] - a[1])[0], open = big && big[0] !== (base || TOP) && big[1] > files.length * 0.55 ? big[0] : null, group = (f: string) => { const s = f.slice(pre.length).split("/"); if (s.length < 2) return base || TOP; const k = pre + s[0]; if (k !== open) return k; return s.length > 2 ? `${k}/${s[1]}` : k; };
  let groups = new Map<string, string[]>(); for (const f of files) { const k = group(f), g = groups.get(k); if (g) g.push(f); else groups.set(k, [f]); }
  if (groups.size > 26) { const list = [...groups].sort((a, b) => b[1].length - a[1].length), rest = list.slice(25).flatMap((g) => g[1]); groups = new Map([...list.slice(0, 25), ["smaller folders", rest]]); }
  const order = [...groups].sort((a, b) => (a[0] < b[0] ? -1 : 1)), hole = files.length < 40 ? 0.3 : 0.2, pad = Math.min(0.045, 1.2 / Math.max(1, order.length)), room = Math.PI * 2 - pad * order.length, weight = order.map((g) => Math.pow(g[1].length, 0.72) + 1.2), sum = weight.reduce((a, b) => a + b, 0) || 1, dots: Dot[] = [], arcs: Arc[] = []; let at = -Math.PI / 2, small = 0.06;
  order.forEach(([dir, list], i) => {
    const w = (weight[i] / sum) * room, n = list.length, rows = (s: number) => { const out: [number, number][] = []; for (let r = hole + s / 2; r <= 1.0001 - s / 2 + 1e-9; r += s) out.push([r, Math.max(1, Math.floor((r * w) / s))]); return out; };
    let s = Math.min(0.13, Math.sqrt((w * (1 - hole * hole)) / 2 / n) * 1.12); for (let k = 0; k < 60 && rows(s).reduce((a, r) => a + r[1], 0) < n; k++) s *= 0.965; small = Math.min(small, s * 0.4);
    list.sort((a, b) => { const x = parentOf(a), y = parentOf(b); return x === y ? (a < b ? -1 : 1) : x < y ? -1 : 1; }); const R = rows(s), seats = R.reduce((a, r) => a + r[1], 0); let k = 0;
    // Spare seats are spread over all rows, so that a sector is evenly filled to its edge.
    R.forEach(([r, m], j) => { const left = n - k, after = R.slice(j + 1).reduce((a, x) => a + x[1], 0), c = Math.min(m, Math.max(left - after, Math.min(left, Math.round((m * n) / seats)))); for (let q = 0; q < c; q++) dots.push({ path: list[k++], dir, a: at + ((q + 0.5) / c) * w, r }); });
    arcs.push({ dir, a: at, b: at + w, n }); at += w + pad;
  });
  return { dots, arcs, dot: small };
}

/** Groups of files that import each other in a circle, largest first. */
export function circles(edges: [string, string][]): string[][] {
  const out = new Map<string, string[]>(); for (const [a, b] of edges) { if (a === b) continue; const x = out.get(a); if (x) x.push(b); else out.set(a, [b]); if (!out.has(b)) out.set(b, []); }
  const no = new Map<string, number>(), low = new Map<string, number>(), stack: string[] = [], on = new Set<string>(), found: string[][] = []; let n = 0;
  for (const root of out.keys()) { if (no.has(root)) continue; const work: [string, number][] = [[root, 0]]; while (work.length) { const top = work[work.length - 1], [v, i] = top; if (!i) { no.set(v, n); low.set(v, n++); stack.push(v); on.add(v); } const next = out.get(v)!; if (i < next.length) { top[1]++; const w = next[i]; if (!no.has(w)) work.push([w, 0]); else if (on.has(w)) low.set(v, Math.min(low.get(v)!, no.get(w)!)); continue; } work.pop(); if (work.length) { const u = work[work.length - 1][0]; low.set(u, Math.min(low.get(u)!, low.get(v)!)); } if (low.get(v) === no.get(v)) { const c: string[] = []; for (;;) { const w = stack.pop()!; on.delete(w); c.push(w); if (w === v) break; } if (c.length > 1) found.push(c.reverse()); } } }
  return found.sort((a, b) => b.length - a.length);
}
export const typesIn = (files: FileCell[]) => { const m = new Map<string, [number, number]>(); for (const f of files) { const k = typeOf(f[0]), x = m.get(k) ?? [0, 0]; x[0]++; x[1] += f[1]; m.set(k, x); } return [...m].map(([k, [n, b]]) => ({ type: k, n, bytes: b })).sort((a, b) => b.n - a.n || b.bytes - a.bytes); };
