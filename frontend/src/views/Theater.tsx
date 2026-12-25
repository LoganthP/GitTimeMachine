import { Expand, Pause, Play, Shrink, SkipBack, SkipForward, StepForward } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useGet, type Refs, type Repo } from "../api";
import { date, isoDay, num, plural, short } from "../format";
import { useCanvas } from "../parts/canvas";
import { Avatar, Delta, Empty, Problem, Skeleton, Status } from "../parts/ui";
import { countAt, drawRings, hitRings, rings, type Lives } from "../rings";
import { go, say, setPref, still, to, useKeys, usePrefs, useRoute } from "../store";

/** Commits worth stopping at: the first and last, tags, merges that brought many files, and the largest changes. */
export function milestones(l: Lives, tags: Map<string, string>, most = 12) {
  const n = l.commits.length, out = new Map<number, string>(), size = (i: number) => l.commits[i].adds + l.commits[i].dels;
  const tagged = l.commits.map((c, i) => [i, tags.get(c.oid)] as const).filter((t) => t[1]), few = Math.ceil(most * 0.6);
  // A project with hundreds of tags would turn every commit into a milestone, so they are thinned out evenly.
  tagged.filter((_, k) => tagged.length <= most || Math.floor((k * few) / tagged.length) !== Math.floor(((k - 1) * few) / tagged.length)).forEach(([i, t]) => out.set(i, `Tagged ${t}`));
  if (n) { if (!out.has(0)) out.set(0, "The beginning"); if (!out.has(n - 1)) out.set(n - 1, "Where it stands now"); }
  const rest = l.commits.map((_, i) => i).filter((i) => !out.has(i)).sort((a, b) => size(b) - size(a));
  for (const i of rest) { if (out.size >= most || size(i) < 20) break; const d = l.events[i].filter((e) => e[1] === "D").length, r = l.events[i].filter((e) => e[1] === "R").length, a = l.events[i].filter((e) => e[1] === "A").length; out.set(i, l.commits[i].merge ? "A branch comes together" : r > 3 ? "Files move" : d > a && d > 2 ? "Clearing out" : a > 5 ? "New ground" : "A large change"); }
  return [...out].sort((a, b) => a[0] - b[0]);
}
export function Theater({ repo: { id, name } }: { repo: Repo }) {
  const { q } = useRoute(), { speed } = usePrefs(), refs = useGet<Refs>(`/repos/${id}/refs`);
  const l = useGet<Lives>(`/repos/${id}/lives${q.ref ? `?ref=${encodeURIComponent(q.ref)}` : ""}`, { staleTime: 60_000 }), L = l.data, R = useMemo(() => (L ? rings(L) : null), [L]);
  const tags = useMemo(() => new Map((refs.data?.refs ?? []).filter((r) => r.kind === "tag").map((r) => [r.oid, r.name])), [refs.data]), stops = useMemo(() => (L ? milestones(L, tags) : []), [L, tags]);
  const n = L?.commits.length ?? 0, start = L && q.at ? L.commits.findIndex((c) => c.oid === q.at) : -1;
  const at = useRef(0), [pos, setPos] = useState(0), [playing, setPlaying] = useState(false), [hover, setHover] = useState<string | null>(null), stage = useRef<HTMLDivElement>(null), [full, setFull] = useState(false);
  const G = (w: number, h: number) => ({ cx: w > 1000 ? w * 0.52 : w / 2, cy: h / 2, r: Math.min(w * (w > 1000 ? 0.27 : 0.38), h / 2 - 34) });
  const { ref, now, size } = useCanvas((g, w, h, p) => {
    if (!R || !L) return;
    const { cx, cy, r } = G(w, h), i = Math.floor(at.current + 1e-6), f = at.current - i, c = L.commits[i];
    // The author stands outside the rings and is linked to what the commit touched.
    let a = 0; for (const ch of c.email) a = (a * 33 + ch.charCodeAt(0)) % 628; a /= 100;
    const ax = cx + Math.cos(a) * r * 1.2, ay = cy + Math.sin(a) * r * 1.12;
    if (w > 700) { g.lineWidth = 1; for (const [k] of L.events[i].slice(0, 90)) { const s = R.seeds[k]; g.strokeStyle = p.cyan; g.globalAlpha = 0.34 * (1 - f); g.beginPath(); g.moveTo(ax, ay); g.quadraticCurveTo((ax + cx + s.x * r) / 2 + (cy - ay) * 0.12, (ay + cy + s.y * r) / 2, cx + s.x * r, cy + s.y * r); g.stroke(); } g.globalAlpha = 1; g.fillStyle = p.text; g.beginPath(); g.arc(ax, ay, 5, 0, 7); g.fill(); g.font = "500 12px 'Geologica Variable', sans-serif"; g.textAlign = ax > cx ? "left" : "right"; g.textBaseline = "middle"; g.fillText(c.author, ax + (ax > cx ? 11 : -11), ay); g.textAlign = "left"; }
    drawRings(g, R, at.current, cx, cy, r, p, { labels: w > 560, hover });
  }, [R, hover]);
  const goTo = (i: number) => { const x = Math.max(0, Math.min(n - 1, i)); at.current = x; setPos(x); now(); };
  useEffect(() => { if (n) goTo(start >= 0 ? start : 0); if (q.at && L && start < 0) say("That commit is not on this branch's main line, so the replay starts at the beginning"); }, [L]); // eslint-disable-line
  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = performance.now();
    const f = (t: number) => { const next = Math.min(n - 1, at.current + (Math.max(0, t - last) / 1000) * speed); last = t; const a = Math.floor(at.current), b = Math.floor(next); at.current = still() ? b === a ? next : b : next; now(); if (a !== b) setPos(b); if (next >= n - 1) { setPos(n - 1); setPlaying(false); return; } raf = requestAnimationFrame(f); };
    raf = requestAnimationFrame(f); return () => cancelAnimationFrame(raf);
  }, [playing, speed, n, now]);
  useEffect(() => { if (!playing && n) { at.current = pos; now(); const o = L!.commits[pos].oid; const t = setTimeout(() => go(to(id, "theater", { ref: q.ref, at: o }), true), 250); return () => clearTimeout(t); } }, [playing, pos]); // eslint-disable-line
  useEffect(() => { const f = () => setFull(!!document.fullscreenElement); document.addEventListener("fullscreenchange", f); return () => document.removeEventListener("fullscreenchange", f); }, []);
  const toggle = () => { if (!playing && pos >= n - 1) goTo(0); setPlaying(!playing); }, leap = (d: 1 | -1) => { setPlaying(false); const s = d > 0 ? stops.find((s) => s[0] > pos) : [...stops].reverse().find((s) => s[0] < pos); if (s) goTo(s[0]); }, step = (d: number) => { setPlaying(false); goTo(pos + d); };
  useKeys({ " ": toggle, ArrowRight: () => step(1), ArrowLeft: () => step(-1), Home: () => step(-1e9), End: () => step(1e9), n: () => leap(1), p: () => leap(-1) });
  if (l.error) return <Problem error={l.error} retry={() => l.refetch()} />;
  if (!L || !R) return <Skeleton rows={10} h={24} />;
  if (!n) return <Empty>There is nothing to replay yet.</Empty>;
  const c = L.commits[pos], ev = L.events[pos], files = countAt(R, pos), stop = stops.find((s) => s[0] === pos);
  const find = (e: React.MouseEvent) => { const b = e.currentTarget.getBoundingClientRect(), { cx, cy, r } = G(size.w, size.h); return hitRings(R, pos, e.clientX - b.left - cx, e.clientY - b.top - cy, r); };
  return (
    <div ref={stage} className="ambient flex h-full flex-col" data-testid="theater" data-pos={pos} data-files={files} data-oid={c.oid}>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <canvas ref={ref} role="img" aria-label={`${files} files of ${name} at commit ${pos + 1} of ${n}`} className={`absolute inset-0 h-full w-full ${hover ? "cursor-pointer" : ""}`} onMouseMove={(e) => setHover(find(e)?.path ?? null)} onMouseLeave={() => setHover(null)} onClick={(e) => { const s = find(e); if (s) go(to(id, "lens", { path: s.path, at: c.oid })); }} />
        <div className="pointer-events-none absolute left-7 top-6 max-w-[23rem] space-y-3 max-sm:left-4 max-sm:top-3 max-sm:max-w-[80%]">
          <p className="figure text-[56px] max-xl:text-[40px] max-sm:text-[28px]">{date(c.time)}</p>
          <AnimatePresence mode="popLayout"><motion.div key={c.oid} initial={still() || speed > 4 ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}><p className="line-clamp-3 text-[18px] font-light">{c.summary}</p><p className="mt-1.5 flex items-center text-dim"><Avatar name={c.author} />{c.author}, <span className="hash ml-1">{short(c.oid)}</span></p></motion.div></AnimatePresence>
          <p className="max-sm:hidden"><span className="figure text-[30px]">{num(files)}</span> <span className="text-dim">files</span></p>
          {stop && <p className="text-cyan max-sm:hidden">{stop[1]}</p>}
        </div>
        <div className="absolute bottom-3 right-6 top-6 flex w-72 flex-col justify-start max-xl:hidden" aria-label="Changes in this commit"><p className="mb-1 flex justify-between text-dim"><span>{plural(ev.length, "file")} changed</span><Delta a={c.adds} d={c.dels} /></p>
          <div className="min-h-0 overflow-hidden">{ev.slice(0, 24).map(([k, s]) => <button key={k + s} className="flex w-full items-center gap-2 py-0.5 text-left hover:text-cyan" onClick={() => go(to(id, "commits", { sel: c.oid, file: R.seeds[k].path }))}><Status s={s} /><span className="hash truncate">{R.seeds[k].path}</span></button>)}{ev.length > 24 && <p className="text-dim">and {num(ev.length - 24)} more</p>}</div></div>
        {hover && <p className="glass pointer-events-none absolute bottom-3 left-7 rounded-lg px-3 py-1.5 hash">{hover}</p>}
      </div>
      <div className="glass shrink-0 px-6 pb-3 pt-2 max-sm:px-3">
        <div className="relative h-5">{stops.map(([i, s]) => <button key={i} className={`absolute top-1 size-2.5 -translate-x-1/2 rotate-45 border border-cyan ${i <= pos ? "bg-cyan" : "bg-bg"}`} style={{ left: `calc(${n > 1 ? (i / (n - 1)) * 100 : 50}% + ${2.5 - (n > 1 ? i / (n - 1) : 0.5) * 5}px)` }} aria-label={`Milestone: ${s}, ${L.commits[i].summary}`} title={`${s}: ${L.commits[i].summary}`} onClick={() => { setPlaying(false); goTo(i); }} />)}</div>
        <input type="range" aria-label="Position in the replay" aria-valuetext={`Commit ${pos + 1} of ${n}`} min={0} max={n - 1} value={pos} style={{ "--fill": `${n > 1 ? (pos / (n - 1)) * 100 : 100}%` } as React.CSSProperties} onChange={(e) => { setPlaying(false); goTo(+e.target.value); }} />
        <div className="mt-1 flex flex-wrap items-center gap-2"><button className="btn quiet icon" aria-label="Previous commit" title="Previous commit (Left arrow)" disabled={!pos} onClick={() => step(-1)}><SkipBack size={16} /></button><button className="btn main w-24" onClick={toggle}>{playing ? <><Pause size={15} />Pause</> : <><Play size={15} />Play</>}</button><button className="btn quiet icon" aria-label="Next commit" title="Next commit (Right arrow)" disabled={pos >= n - 1} onClick={() => step(1)}><SkipForward size={16} /></button><button className="btn" title="Next milestone (N)" disabled={!stops.some((s) => s[0] > pos)} onClick={() => leap(1)}><StepForward size={15} />Next milestone</button><span className="tabular-nums" data-testid="position">Commit {num(pos + 1)} of {num(n)}</span>
          <div className="ml-auto flex flex-wrap items-center gap-2 max-sm:ml-0"><select aria-label="Speed" className="field" value={speed} onChange={(e) => setPref("speed", +e.target.value)}>{[0.5, 1, 2, 4, 8, 16].map((s) => <option key={s} value={s}>{s} per second</option>)}</select>
            <input aria-label="Date" type="date" className="field" value={isoDay(c.time)} onChange={(e) => { const t = new Date(`${e.target.value}T23:59:59`).getTime() / 1000; if (Number.isNaN(t)) return; let b = 0; L.commits.forEach((x, i) => { if (x.time <= t) b = i; }); setPlaying(false); goTo(b); }} />
            <select aria-label="Branch" className="field max-w-40" value={q.ref ?? ""} onChange={(e) => { setPlaying(false); go(to(id, "theater", { ref: e.target.value })); }}><option value="">{refs.data?.head_branch ?? "HEAD"}</option>{refs.data?.refs.filter((r) => !r.head).map((r) => <option key={r.kind + r.name}>{r.name}</option>)}</select>
            <button className="btn" onClick={() => go(to(id, "time", { ref: "*", at: c.oid }))}>Inspect</button><button className="btn quiet icon" aria-label={full ? "Leave full screen" : "Full screen"} onClick={() => (full ? document.exitFullscreen() : stage.current!.requestFullscreen().catch(() => say("The browser did not allow full screen", true)))}>{full ? <Shrink size={16} /> : <Expand size={16} />}</button></div></div>
      </div>
    </div>
  );
}
