import { ArrowDownToLine, Copy, Loader2, TriangleAlert, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ApiError, post, qs, useGet, type Commit, type Job, type Ref, type Refs } from "../api";
import { date, num, short, statusColor, statusWord } from "../format";
import { say, copy, still, useToasts } from "../store";

export const Spinner = () => <Loader2 size={16} className="animate-spin text-dim" aria-label="Loading" />;
export const Skeleton = ({ rows = 6, h = 16 }: { rows?: number; h?: number }) => (
  <div className="space-y-3 p-4" role="status" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <div key={i} className="skel" style={{ height: h, width: `${92 - ((i * 17) % 40)}%` }} />)}</div>
);
export function Problem({ error, retry }: { error: ApiError | Error; retry?: () => void }) {
  return (
    <div role="alert" className="m-4 flex max-w-xl gap-3 rounded-lg border border-red/50 p-4">
      <TriangleAlert size={18} className="mt-0.5 shrink-0 text-red" />
      <div className="min-w-0 space-y-1">
        <p>{error.message}</p>
        {error instanceof ApiError && error.hint && <p className="text-dim">{error.hint}</p>}
        {retry && <button className="btn mt-2" onClick={retry}>Try again</button>}
      </div>
    </div>
  );
}
export const Empty = ({ children }: { children: ReactNode }) => <div className="max-w-prose p-6 text-dim">{children}</div>;

export function Hash({ oid, onClick }: { oid: string; onClick?: () => void }) {
  return (
    <span className="inline-flex items-center gap-1">
      {onClick ? <button className="hash link" onClick={onClick}>{short(oid)}</button> : <span className="hash">{short(oid)}</span>}
      <button className="text-dim hover:text-text" aria-label="Copy full hash" title="Copy full hash" onClick={() => copy(oid, "Hash copied")}><Copy size={12} /></button>
    </span>
  );
}
export const Status = ({ s }: { s: string }) => <span className={`hash inline-block w-3 shrink-0 text-center font-bold ${statusColor[s] ?? ""}`} title={statusWord[s] ?? s}><span aria-hidden>{s}</span><span className="sr-only">{statusWord[s]}</span></span>;
export const Delta = ({ a, d, binary }: { a: number; d: number; binary?: boolean }) => binary ? <span className="text-dim">binary</span> : (
  <span className="hash whitespace-nowrap"><span className="text-green">+{num(a)}</span> <span className="text-red">−{num(d)}</span></span>
);
export const PathName = ({ path, old }: { path: string; old?: string | null }) => {
  const i = path.lastIndexOf("/") + 1;
  return <span className="min-w-0 truncate" title={old ? `${old} → ${path}` : path}>{old && <span className="text-dim">{old} → </span>}<span className="text-dim">{path.slice(0, i)}</span>{path.slice(i)}</span>;
};
export const Download = ({ href, children = "Download" }: { href: string; children?: ReactNode }) => <a className="btn" href={href} download><ArrowDownToLine size={15} />{children}</a>;

export function Tabs<T extends string>({ value, set, items, label }: { value: T; set: (v: T) => void; items: [T, ReactNode][]; label: string }) {
  const id = useId();
  return (
    <div role="tablist" aria-label={label} className="flex gap-1">
      {items.map(([k, t]) => (
        <button key={k} role="tab" aria-selected={k === value} onClick={() => set(k)} className={`relative px-3 py-2 ${k === value ? "text-text" : "text-dim hover:text-text"}`}>
          {t}{k === value && <motion.span layoutId={id} className="absolute inset-x-2 -bottom-px h-0.5 bg-cyan" transition={{ duration: still() ? 0 : 0.2 }} />}
        </button>
      ))}
    </div>
  );
}
export function Modal({ title, close, children, wide }: { title: string; close: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} role="dialog" aria-label={title} onCancel={(e) => { e.preventDefault(); close(); }} onClick={(e) => e.target === ref.current && close()}
      className={`m-auto max-h-[86vh] w-[calc(100vw-24px)] overflow-hidden rounded-xl border border-line bg-panel p-0 text-text shadow-(--shadow) backdrop:bg-black/50 ${wide ? "max-w-5xl" : "max-w-xl"}`}>
      <div className="flex max-h-[86vh] flex-col">
        <div className="flex items-center justify-between border-b border-line px-4 py-2"><h2>{title}</h2><button className="btn quiet icon" aria-label="Close" onClick={close}><X size={16} /></button></div>
        <div className="min-h-0 overflow-auto">{children}</div>
      </div>
    </dialog>
  );
}
export function Toasts() {
  const t = useToasts();
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2" role="status" aria-live="polite">
      <AnimatePresence>
        {t.map((x) => <motion.div key={x.id} initial={{ opacity: 0, y: still() ? 0 : 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className={`rounded-lg border bg-raise px-4 py-2 shadow-(--shadow) ${x.bad ? "border-red" : "border-line"}`}>{x.text}</motion.div>)}
      </AnimatePresence>
    </div>
  );
}

/** Follows a server task until it ends. Shows the counts that the server reports. */
export function JobProgress({ id, done }: { id: string; done: (j: Job) => void }) {
  const j = useGet<Job>(`/jobs/${id}`, { refetchInterval: (q) => (q.state.data && q.state.data.status !== "running") || q.state.error ? false : 350, staleTime: 0 });
  const cb = useRef(done);
  cb.current = done;
  useEffect(() => { if (j.data && j.data.status !== "running") cb.current(j.data); }, [j.data]);
  if (j.error) return <Problem error={j.error} retry={() => j.refetch()} />;
  const d = j.data;
  if (d?.status === "failed") return <Problem error={new ApiError(d.error ?? "The task failed.", d.hint, 0)} />;
  const pct = d?.total ? Math.round((d.done / d.total) * 100) : null;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-4">
        <span>{d?.phase ?? "Starting"}{d && d.done > 0 && <span className="text-dim">, {num(d.done)}{d.total ? ` of ${num(d.total)}` : ""}</span>}</span>
        <button className="btn" onClick={() => post(`/jobs/${id}/cancel`).catch((e:Error)=>say(e.message,true))}>Cancel</button>
      </div>
      <div className="h-1.5 overflow-hidden rounded bg-raise" role="progressbar" aria-label="Progress" aria-valuenow={pct ?? undefined}>
        {pct === null ? <div className="skel h-full" /> : <div className="h-full bg-cyan transition-[width] duration-200" style={{ width: `${pct}%` }} />}
      </div>
    </div>
  );
}

export function useOutside(close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const f = (e: Event) => { if (!ref.current?.contains(e.target as Node)) close(); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    addEventListener("pointerdown", f); addEventListener("keydown", k);
    return () => { removeEventListener("pointerdown", f); removeEventListener("keydown", k); };
  });
  return ref;
}
/** Follows a value that changes all the time, but not more often than every `ms`. */
export function usePaced<T>(v: T, ms: number): T {
  const [slow, set] = useState(v), last = useRef(0);
  useEffect(() => { const wait = ms - (performance.now() - last.current), go = () => { last.current = performance.now(); set(v); }; if (wait <= 0) { go(); return; } const t = setTimeout(go, wait); return () => clearTimeout(t); }, [v, ms]);
  return slow;
}
export function useDebounced<T>(v: T, ms = 220) {
  const [d, set] = useState(v);
  useEffect(() => { const t = setTimeout(() => set(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

/** Chooses a commit by branch, tag, hash or message. */
export function RevPicker({ repo, value, set, worktree, label }: { repo: string; value: string; set: (v: string) => void; worktree?: boolean; label: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const q = useDebounced(text.trim());
  const ref = useOutside(() => setOpen(false));
  const refs = useGet<Refs>(`/repos/${repo}/refs`);
  const found = useGet<{ commits: Commit[] }>(open ? (q ? `/repos/${repo}/search${qs({ q })}` : `/repos/${repo}/commits?limit=8`) : null);
  const pick = (v: string) => { set(v); setOpen(false); setText(""); };
  const match = (r: Ref) => r.name.toLowerCase().includes(text.toLowerCase());
  const shown = value === "WORKTREE" ? "Working files" : /^[0-9a-f]{40}$/.test(value) ? short(value) : value;
  const opt = "flex w-full items-baseline gap-2 px-3 py-1.5 text-left hover:bg-raise focus-visible:bg-raise";
  return (
    <div ref={ref} className="relative min-w-0">
      <button className="btn w-full max-w-72 justify-start" aria-label={`${label}: ${shown || "choose"}`} aria-expanded={open} onClick={() => setOpen(!open)}><span className="text-dim">{label}</span><span className="hash truncate">{shown || "choose"}</span></button>
      {open && (
        <div className="panel absolute left-0 z-40 mt-1 w-80 max-w-[90vw] shadow-(--shadow)">
          <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) pick(text.trim()); }}><input autoFocus className="field m-2 w-[calc(100%-16px)]" aria-label="Find a version" placeholder="Branch, tag, hash or message" value={text} onChange={(e) => setText(e.target.value)} /></form>
          <div className="max-h-80 overflow-auto pb-2">
            {worktree && !refs.data?.bare && !text && <button className={opt} onClick={() => pick("WORKTREE")}>Working files <span className="text-dim">as they are on disk</span></button>}
            {refs.data?.refs.filter(match).slice(0, 30).map((r) => <button key={r.kind + r.name} className={opt} onClick={() => pick(r.name)}><span className="truncate">{r.name}</span><span className="ml-auto shrink-0 text-dim">{r.kind === "remote" ? "remote branch" : r.kind}</span></button>)}
            {found.data?.commits.map((c) => <button key={c.oid} className={opt} onClick={() => pick(c.oid)}><span className="hash shrink-0 text-cyan">{short(c.oid)}</span><span className="truncate">{c.summary}</span><span className="ml-auto shrink-0 text-dim">{date(c.time)}</span></button>)}
            {found.isFetching && <div className="p-3"><Spinner /></div>}
          </div>
        </div>
      )}
    </div>
  );
}

/** Initials on a colour that stays the same for the same person. */
export function Avatar({ name, size = 20 }: { name: string; size?: number }) {
  let h = 7; for (const c of name) h = (h * 31 + c.codePointAt(0)!) % 360;
  return <span aria-hidden className="avatar shrink-0" style={{ background: `oklch(0.78 0.09 ${h})`, width: size, height: size, fontSize: size * 0.5 }}>{(name.trim()[0] ?? "?").toUpperCase()}</span>;
}
export const Section = ({ title, note, side, children, className = "" }: { title: ReactNode; note?: ReactNode; side?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={`min-w-0 ${className}`}><div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-1"><div><h2>{title}</h2>{note && <p className="text-dim">{note}</p>}</div>{side}</div>{children}</section>
);
export const Figure = ({ n, label, tone = "", onClick, size = 34 }: { n: ReactNode; label: ReactNode; tone?: string; onClick?: () => void; size?: number }) => {
  const c = <><span className={`figure block ${tone}`} style={{ fontSize: size }}>{n}</span><span className="mt-1.5 block text-dim">{label}</span></>;
  return onClick ? <button className="text-left hover:[&>.figure]:text-cyan" onClick={onClick}>{c}</button> : <div>{c}</div>;
};
export function Segments<T extends string>({ value, set, items, label }: { value: T; set: (v: T) => void; items: [T, ReactNode][]; label: string }) {
  return <div role="group" aria-label={label} className="flex rounded-lg border border-line p-0.5">{items.map(([k, t]) => <button key={k} aria-pressed={k === value} onClick={() => set(k)} className={`rounded-md px-3 py-1 transition-colors ${k === value ? "bg-raise text-text shadow-sm" : "text-dim hover:text-text"}`}>{t}</button>)}</div>;
}
export function save(name: string, body: BlobPart, type: string) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([body], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30_000); say(`${name} saved to your downloads`);
}
