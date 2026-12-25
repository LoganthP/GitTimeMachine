import { useQueries } from "@tanstack/react-query";
import { Box, Minus, Plus, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { get, qs, useGet, type Commit, type CommitFull, type Ref, type Refs, type Repo } from "../api";
import { date, num, plural, short, when } from "../format";
import { CommitDetail, RefTag } from "../parts/CommitDetail";
import { Delta, Problem, Skeleton, useDebounced } from "../parts/ui";
import { go, still, to, useKeys, useRoute } from "../store";
import { dayRange, TYPES } from "./Commits";

type GRow = Commit & { lane: number; row: number };
type Edge = [from: number, fl: number, to: number, tl: number, via: number, first: number];
interface Page { total: number; lanes: number; offset: number; rows: GRow[]; edges: Edge[] }
const PAGE = 200, ZOOM = [10, 16, 24, 32, 44];
const COLORS = ["var(--cyan)", "var(--indigo)", "var(--amber)", "var(--violet)", "var(--green)", "var(--red)"];
const color = (l: number) => COLORS[l % COLORS.length];

/** Leaves the child, runs along `via`, then joins the parent. This is the real parent link, never a shortcut. */
export function edgePath([f, fl, t, tl, via]: Edge, h: number, lw: number) {
  const X = (l: number) => 18 + l * lw, y1 = f * h + h / 2, y2 = t * h + h / 2, a = X(fl), v = X(via), b = X(tl);
  let d = `M${a} ${y1}`;
  if (t - f === 1 && fl !== via && via !== tl) return `${d}C${a} ${y1 + h / 2} ${b} ${y2 - h / 2} ${b} ${y2}`;
  if (v !== a) d += `C${a} ${y1 + h * 0.6} ${v} ${y1 + h * 0.4} ${v} ${y1 + h}`;
  if (v !== b) d += `L${v} ${y2 - h}C${v} ${y2 - h * 0.4} ${b} ${y2 - h * 0.6} ${b} ${y2}`;
  else d += `L${b} ${y2}`;
  return d;
}

export function Graph({ repo: { id: repo } }: { repo: Repo }) {
  const { q } = useRoute();
  const refs = useGet<Refs>(`/repos/${repo}/refs`);
  const saved = q.view?.split(",").map(Number), [zoom, setZoom] = useState(saved && ZOOM[saved[0]] ? saved[0] : 3);
  const h = ZOOM[zoom], lw = Math.max(9, h * 0.62);
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 800 });
  const first = Math.max(0, Math.floor(view.top / h) - 10), end = Math.ceil((view.top + view.height) / h) + 10;
  const [author, setAuthor] = useState(q.author ?? ""), [kind, setKind] = useState(q.type ?? ""), [from, setFrom] = useState(""), [until, setUntil] = useState("");
  const who = useDebounced(author);
  const pages = useMemo(() => { const p: number[] = []; for (let i = Math.floor(first / PAGE); i <= Math.floor(end / PAGE); i++) p.push(i); return p; }, [first, end]);
  const got = useQueries({ queries: pages.map((p) => ({ queryKey: [`/repos/${repo}/graph?offset=${p * PAGE}&limit=${PAGE}`], queryFn: () => get<Page>(`/repos/${repo}/graph?offset=${p * PAGE}&limit=${PAGE}`), staleTime: 60_000 })) });
  const data = got.map((g) => g.data).filter((d): d is Page => !!d && (d.rows.length > 0 || d.total === 0));
  const total = data[0]?.total ?? 0, lanes = data[0]?.lanes ?? 1;
  const rows = data.flatMap((d) => d.rows).filter((r) => r.row >= first && r.row <= end);
  const edges = useMemo(() => { const m = new Map<string, Edge>(); for (const d of data) for (const e of d.edges) if (e[0] <= end && e[2] >= first) m.set(`${e[0]}-${e[2]}-${e[5]}`, e); return [...m.values()]; }, [data.length, first, end, got.map((g) => g.dataUpdatedAt).join()]); // eslint-disable-line
  const labels = useMemo(() => { const m = new Map<string, Ref[]>(); refs.data?.refs.forEach((r) => m.set(r.oid, [...(m.get(r.oid) ?? []), r])); return m; }, [refs.data]);

  const [branch,setBranch]=useState("");
  const filter = qs({ref:branch, author: who, type: kind, ...dayRange(from, until) });
  const matches = useGet<number[]>(filter ? `/repos/${repo}/graph/matches${filter}` : null, { placeholderData: (p) => p });
  const matched = useMemo(() => (filter && matches.data ? new Set(matches.data) : null), [filter, matches.data]);
  const sel = q.sel, mode = q.mode;
  const rel = useGet<{ row: number; rows: number[] }>(sel ? `/repos/${repo}/graph/relatives${qs({ commit: sel, mode: mode ?? "ancestors" })}` : null);
  const lit = useMemo(() => (sel && mode && rel.data ? new Set(rel.data.rows) : null), [sel, mode, rel.data]);
  const detail = useGet<CommitFull>(sel ? `/repos/${repo}/commits/${sel}` : null);
  const [hover, setHover] = useState<GRow | null>(null);
  const pick = (oid: string | null, m = mode) => go(to(repo, "graph", { sel: oid, mode: oid ? m : null }), !!sel);

  // The zoom level and the first visible row are part of the address, so a saved place returns to them.
  const written = useRef<string | undefined>(undefined), restored = useRef(false), spot = `${zoom},${Math.round(view.top / h)}`, calm = useDebounced(spot, 400);
  useEffect(() => { if (!total || calm !== spot || calm === (q.view ?? "3,0")) return; written.current = calm; go(to(repo, "graph", { ...q, view: calm === "3,0" ? null : calm }), true); }, [calm]); // eslint-disable-line
  useEffect(() => {
    if (!q.view || !total || q.view === written.current) return;
    const [z, r] = q.view.split(",").map(Number); if (!ZOOM[z] || !Number.isFinite(r)) return;
    written.current = q.view; restored.current = true; setZoom(z); requestAnimationFrame(() => box.current?.scrollTo({ top: r * ZOOM[z] }));
  }, [q.view, !!total]); // eslint-disable-line
  const center = useCallback((row: number) => box.current?.scrollTo({ top: row * h - box.current.clientHeight / 2 + h / 2, behavior: still() ? "auto" : "smooth" }), [h]);
  const target = detail.data && detail.data.oid === sel ? detail.data.row : null;
  useEffect(() => { // Bring a commit opened from elsewhere into view.
    if (target === null || !box.current) return;
    if (restored.current) { restored.current = false; return; }
    const y = target * h, b = box.current;
    if (y < b.scrollTop + 40 || y > b.scrollTop + b.clientHeight - 60) center(target);
  }, [target]); // eslint-disable-line
  const setLevel = (n: number, y = view.height / 2) => {
    const z = Math.max(0, Math.min(ZOOM.length - 1, n)), b = box.current;
    if (!b || z === zoom) return;
    const row = (b.scrollTop + y) / h;
    setZoom(z);
    requestAnimationFrame(() => { b.scrollTop = row * ZOOM[z] - y; });
  };
  const level = useRef(setLevel); level.current = setLevel;
  const zr = useRef(zoom); zr.current = zoom;
  useEffect(() => {
    const b = box.current; if (!b) return;
    const o = new ResizeObserver(() => setView({ top: b.scrollTop, height: b.clientHeight })); o.observe(b);
    const wheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); level.current(zr.current + (e.deltaY < 0 ? 1 : -1), e.clientY - b.getBoundingClientRect().top); } };
    b.addEventListener("wheel", wheel, { passive: false });
    return () => { o.disconnect(); b.removeEventListener("wheel", wheel); };
  }, []);
  // Drag anywhere to pan.
  const drag = useRef<{ x: number; y: number; l: number; t: number; moved: boolean } | null>(null);
  const byRow = (r: number) => data.flatMap((d) => d.rows).find((x) => x.row === r);
  const move = (n: number) => { const r = byRow((target ?? -1) + n); if (r) pick(r.oid); };
  useKeys({ ArrowDown: () => move(1), ArrowUp: () => move(-1), "+": () => setLevel(zoom + 1), "=": () => setLevel(zoom + 1), "-": () => setLevel(zoom - 1), Escape: () => pick(null) });

  const on = (row: number) => (!lit || lit.has(row)) && (!matched || matched.has(row));
  const gw = 36 + lanes * lw, err = got.find((g) => g.error)?.error ?? refs.error;
  const visLane = Math.max(1, ...rows.map((r) => r.lane), ...edges.map((e) => e[4])) + 1;
  const textX = Math.min(gw, 36 + visLane * lw);
  if (err) return <Problem error={err} retry={() => got.forEach((g) => g.refetch())} />;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
        <select className="field max-w-52" aria-label="Center on a branch or tag" value="" onChange={(e) => { const r = refs.data?.refs[+e.target.value]; if (r) pick(r.oid, r.kind === "tag" ? "ancestors" : "branch"); }}>
          <option value="" disabled>Center on branch or tag</option>{refs.data?.refs.map((r, i) => <option key={r.kind + r.name} value={i}>{r.kind === "tag" ? `Tag ${r.name}` : r.name}</option>)}
        </select>
        <select className="field max-w-40" aria-label="Highlight branch history" value={branch} onChange={e=>setBranch(e.target.value)}><option value="">All branches</option>{refs.data?.refs.filter(r=>r.kind!=="tag").map(r=><option key={r.name} value={r.oid}>{r.name}</option>)}</select>
        <input className="field w-40" placeholder="Author" aria-label="Highlight author" value={author} onChange={(e) => setAuthor(e.target.value)} />
        <select className="field" aria-label="Highlight commit type" value={kind} onChange={(e) => setKind(e.target.value)}>{TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <label className="flex items-center gap-2 text-dim">From<input type="date" className="field" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="flex items-center gap-2 text-dim">to<input type="date" className="field" value={until} onChange={(e) => setUntil(e.target.value)} /></label>
        {filter && <button className="btn quiet" onClick={() => { setBranch(""); setAuthor(""); setKind(""); setFrom(""); setUntil(""); }}><X size={14} />Clear ({num(matched?.size ?? 0)} match)</button>}
        {total>60 && <label className="flex gap-2 items-center">Jump<input aria-label="Jump to graph row" type="range" min={0} max={total-1} value={Math.min(total-1,Math.floor((view.top+view.height/2)/h))} onChange={e=>box.current?.scrollTo({top:+e.target.value*h-view.height/2})}/></label>}
        <span className="ml-auto text-dim">{plural(total, "commit")}</span><button className="btn" title="The same commits and links in space" onClick={() => go(to(repo, "observatory", { sel }))}><Box size={15} />3D</button>
        <button className="btn quiet icon" aria-label="Zoom out" title="Zoom out (−)" disabled={!zoom} onClick={() => setLevel(zoom - 1)}><Minus size={16} /></button>
        <button className="btn quiet icon" aria-label="Zoom in" title="Zoom in (+)" disabled={zoom === ZOOM.length - 1} onClick={() => setLevel(zoom + 1)}><Plus size={16} /></button>
      </div>
      {refs.data?.detached && <p className="border-b border-line px-4 py-2 text-amber">HEAD is detached at {short(refs.data.head ?? "")}. New commits made there belong to no branch.</p>}
      <div className="flex min-h-0 flex-1">
        <div ref={box} data-testid="graph" className="relative min-w-0 flex-1 cursor-grab touch-pan-y overflow-auto select-none active:cursor-grabbing" onScroll={(e) => setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}
          onPointerDown={(e) => { if (e.button === 0 && e.pointerType === "mouse") drag.current = { x: e.clientX, y: e.clientY, l: box.current!.scrollLeft, t: box.current!.scrollTop, moved: false }; }}
          onPointerMove={(e) => { const d = drag.current; if (!d) return; if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 4) d.moved = true; if (d.moved) box.current!.scrollTo(d.l - e.clientX + d.x, d.t - e.clientY + d.y); }}
          onPointerUp={() => setTimeout(() => { drag.current = null; })} onPointerLeave={() => { drag.current = null; setHover(null); }}>
          {!data.length && <Skeleton rows={14} />}
          <div className="relative" style={{ height: total * h + 20, minWidth: textX + (h >= 24 ? 560 : 40) }}>
            <svg className="pointer-events-none absolute left-0 top-0 z-[1]" width={gw} height={total * h} aria-hidden>
              {edges.map((e) => {
                const hot = lit ? lit.has(e[0]) && lit.has(e[2]) : false, dim = (lit || matched) && !hot && !(on(e[0]) && on(e[2]));
                const near = !lit && target !== null && (e[0] === target || e[2] === target);
                return <path className={hot ? "trace" : ""} pathLength="1" key={`${e[0]}-${e[2]}-${e[5]}`} d={edgePath(e, h, lw)} fill="none" stroke={color(e[4])} strokeWidth={hot || near ? 3 : 1.75} style={{ opacity: dim ? 0.16 : 1, transition: still() ? undefined : "opacity .25s, stroke-width .25s, d .25s" }} />;
              })}
              {rows.map((r) => {
                const x = 18 + r.lane * lw, y = r.row * h + h / 2, R = Math.min(6, h * 0.24), op = on(r.row) ? 1 : 0.22, head = r.oid === refs.data?.head, tag = labels.get(r.oid)?.some((l) => l.kind === "tag");
                return (
                  <g key={r.oid} style={{ opacity: op, transition: "opacity .25s" }}>
                    {sel === r.oid && <circle className="halo" cx={x} cy={y} r={R + 5} fill="none" stroke="var(--text)" strokeWidth={2} />}
                    {tag && <rect x={x - R - 1.5} y={y - R - 1.5} width={2 * R + 3} height={2 * R + 3} fill="var(--bg)" stroke="var(--amber)" strokeWidth={2} transform={`rotate(45 ${x} ${y})`} />}
                    {r.merge ? <><circle cx={x} cy={y} r={R} fill="var(--bg)" stroke={color(r.lane)} strokeWidth={2} /><circle cx={x} cy={y} r={R * 0.35} fill={color(r.lane)} /></> : <circle cx={x} cy={y} r={R * 0.85} fill={color(r.lane)} />}
                    {head && <circle cx={x} cy={y} r={R + 3} fill="none" stroke="var(--cyan)" strokeWidth={1.5} strokeDasharray="3 2" />}
                  </g>
                );
              })}
            </svg>
            {rows.map((r) => (
              <button key={r.oid} data-oid={r.oid} aria-current={sel === r.oid} aria-label={`${r.summary}, ${r.author}, ${date(r.time)}`} className={`absolute left-0 flex w-full items-center gap-3 pr-4 text-left hover:bg-raise/60 ${sel === r.oid ? "bg-raise/80" : ""}`} style={{ top: r.row * h, height: h, paddingLeft: textX, opacity: on(r.row) ? 1 : 0.35, zIndex: 0 }}
                onMouseEnter={() => setHover(r)} onFocus={() => setHover(r)} onClick={() => { if (!drag.current?.moved) pick(sel === r.oid ? null : r.oid); }}>
                {h >= 24 && <>
                  {r.oid === refs.data?.head && <span className="shrink-0 rounded bg-cyan px-1.5 text-[12px] font-semibold text-(--on-accent)">HEAD</span>}
                  {labels.get(r.oid)?.slice(0, 3).map((l) => <RefTag key={l.kind + l.name} r={l} />)}
                  <span className="min-w-0 flex-1 truncate">{r.summary || "(no message)"}</span>
                  <span className="w-36 shrink-0 truncate text-dim">{r.author}</span><span className="w-24 shrink-0 text-dim">{date(r.time)}</span><span className="hash shrink-0 text-dim">{short(r.oid)}</span>
                </>}
              </button>
            ))}
          </div>
          {hover && <div className="panel pointer-events-none sticky bottom-3 left-3 z-10 inline-block max-w-md space-y-1 p-3 shadow-(--shadow)" data-testid="preview">
            <p className="font-semibold">{hover.summary}</p><p className="text-dim">{hover.author}, {when(hover.time, hover.date)}</p><p className="flex gap-4"><span className="hash">{short(hover.oid)}</span>{hover.merge ? <span className="text-violet">Merge of {hover.parents.length} parents</span> : <Delta a={hover.adds} d={hover.dels} />}</p>
          </div>}
        </div>
        <AnimatePresence>
          {sel && (
            <motion.aside key="d" initial={still() ? false : { x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.22 }} className="w-[400px] max-w-full shrink-0 overflow-auto border-l border-line bg-panel max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-20" aria-label="Commit details">
              <div className="flex flex-wrap items-center gap-1 border-b border-line p-2">
                {([["ancestors", "Ancestors"], ["descendants", "Descendants"], ["branch", "Trace branch"]] as const).map(([m, l]) => <button key={m} className="btn" aria-pressed={mode === m} onClick={() => pick(sel, mode === m ? "" : m)}>{l}</button>)}
                <button className="btn quiet icon ml-auto" aria-label="Close details" onClick={() => pick(null)}><X size={16} /></button>
                {lit && <p className="w-full px-1 text-dim">{plural(lit.size, "commit")} highlighted, including this one</p>}
              </div>
              {detail.error ? <Problem error={detail.error} /> : detail.data ? <CommitDetail c={detail.data} repo={repo} pick={(f) => go(to(repo, "commits", { sel, file: f.path }))} /> : <Skeleton />}
            </motion.aside>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
