import { useQueryClient } from "@tanstack/react-query";
import gsap from "gsap";
import { ChevronFirst, ChevronLast, PanelRightClose, PanelRightOpen, Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { get, qs, useGet, type Capsule, type Change, type Commit, type CommitFull, type FileDiff, type Refs, type Repo, type RepoState, type Timeline } from "../api";
import { bytes, date, isoDay, num, plural, when } from "../format";
import { CommitDetail } from "../parts/CommitDetail";
import { palette, usePaletteKey } from "../parts/canvas";
import { Diff } from "../parts/Diff";
import { Scope } from "../parts/Scope";
import { Avatar, Empty, Hash, Problem, Skeleton, Spinner, Tabs, useDebounced } from "../parts/ui";
import { addPick, go, say, setPref, still, to, useKeys, usePrefs, useRoute } from "../store";
import { draw, hit, layout, type Cell, type Layout } from "../strata";

const SPEEDS = [0.5, 1, 2, 4, 8, 16], LEFT = 128;

export function TimeMachine({ repo: { id: repo } }: { repo: Repo }) {
  const { q } = useRoute();
  const { speed, drawer } = usePrefs();
  const qc = useQueryClient();
  const refs = useGet<Refs>(`/repos/${repo}/refs`), caps = useGet<Capsule[]>(`/repos/${repo}/capsules`);
  const ref = q.ref ?? refs.data?.head_branch ?? (refs.data ? "HEAD" : null);
  const mainline = q.line === "main";
  const tl = useGet<Timeline>(ref === null ? null : `/repos/${repo}/timeline${qs({ ref: ref === "*" ? "" : ref, mainline })}`);
  const t = tl.data;
  const pos = useMemo(() => new Map(t?.seq.map((s, i) => [s, i])), [t]);
  const byOid = useMemo(() => new Map(t?.oid.map((o, i) => [o, i])), [t]);
  const bounds = useMemo(() => t?.time.reduce(([lo, hi], v) => [Math.min(lo, v), Math.max(hi, v)], [Infinity, -Infinity]), [t]);
  const last = (t?.oid.length ?? 1) - 1;
  const wanted = q.at ? byOid.get(q.at) : last;
  const index = Math.min(wanted ?? last, last);
  const oid = t?.oid[index];
  // A commit from a link that is on another branch: widen the view instead of showing the wrong commit.
  useEffect(() => { if (t && q.at && !byOid.has(q.at) && ref !== "*") go(to(repo, "time", { ref: "*", at: q.at }), true); }, [t, q.at, byOid, repo, ref]);

  const stateUrl = (o: string) => `/repos/${repo}/state?commit=${o}`;
  const detailUrl = (o: string) => `/repos/${repo}/commits/${o}`;
  const [playing, setPlaying] = useState(false);
  const settled = useDebounced(oid, 90), ready = playing || oid === settled;
  // The previous picture stays until the next tree has arrived, then changes into it. It is never labelled as the new commit.
  const st = useGet<RepoState>(ready && oid ? stateUrl(oid) : null, { placeholderData: (p) => p, staleTime: Infinity });
  const cd = useGet<CommitFull>(ready && oid ? detailUrl(oid) : null, { placeholderData: (p) => p, staleTime: 60_000 });
  const [tab, setTab] = useState<"strata" | "changes">("strata");
  const [file, setFile] = useState<Change | null>(null);
  const [cell, setCell] = useState<Cell | null>(null);
  // Messages for the commits under the lens.
  const chunk = Math.floor(index / 60);
  const [titles, setTitles] = useState(new Map<number, string>());
  useEffect(() => {
    if (!t) return;
    let off = false;
    const seqs = t.seq.slice(Math.max(0, chunk * 60 - 8), chunk * 60 + 68), hi = seqs[seqs.length - 1], lo = seqs[0];
    // Pages of the commit list run from the newest; ask only for those that cover the lens.
    get<{ total: number }>(`/repos/${repo}/commits?limit=1`).then(async ({ total }) => {
      const from = total - 1 - hi, n = hi - lo + 1, got: Commit[] = [];
      for (let o = Math.max(0, from); o < from + n && got.length < 1500; o += 500) got.push(...(await get<{ commits: Commit[] }>(`/repos/${repo}/commits?offset=${o}&limit=${Math.min(500, from + n - o)}`)).commits);
      if (!off) setTitles(new Map(got.flatMap((c) => { const i = pos.get(c.seq); return i === undefined ? [] : [[i, c.summary] as const]; })));
    }).catch(() => undefined); // names are a convenience, the headline below reports real failures
    return () => { off = true; };
  }, [t, chunk, repo, pos]);

  const move = useCallback((i: number) => { if (t) go(to(repo, "time", { ref: q.ref, line: q.line, at: t.oid[Math.max(0, Math.min(last, i))] }), true); }, [t, repo, q.ref, q.line, last]);
  const step = (n: number) => { setPlaying(false); move(index + n); };
  const load = useCallback((i: number) => t && i <= last ? Promise.all([qc.fetchQuery({ queryKey: [stateUrl(t.oid[i])], queryFn: () => get(stateUrl(t.oid[i])), staleTime: Infinity }), qc.fetchQuery({ queryKey: [detailUrl(t.oid[i])], queryFn: () => get(detailUrl(t.oid[i])), staleTime: 60_000 })]) : Promise.resolve([]), [t, last, qc, repo]); // eslint-disable-line

  // Playback waits for the next commit's real tree before it moves on.
  useEffect(() => {
    if (!playing || !t) return;
    if (index >= last) { setPlaying(false); return; }
    let off = false;
    const pause = new Promise((r) => setTimeout(r, 1000 / speed));
    Promise.all([load(index + 1), pause]).then(() => { if (!off) move(index + 1); }).catch((e) => { if (!off) { setPlaying(false); say(e.message, true); } });
    load(index + 2).catch(() => undefined);
    return () => { off = true; };
  }, [playing, index, speed, t, last, load, move]);
  const toggle = () => { if (!playing && index >= last) move(0); setPlaying(!playing); };
  useKeys({ " ": toggle, ArrowLeft: () => step(-1), ArrowRight: () => step(1), Home: () => step(-Infinity), End: () => step(Infinity) });

  // ---------- the Time Travel transition ----------
  const at = useRef(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<{ from: Layout | null; to: Layout | null; t: number; hover: string | null }>({ from: null, to: null, t: 1, hover: null });
  const [box, setBox] = useState({ w: 0, h: 0 });
  const theme = usePaletteKey();
  const paint = useCallback(() => {
    const cv = canvas.current, s = scene.current;
    if (!cv || !s.to || !box.w) return;
    const dpr = devicePixelRatio || 1, g = cv.getContext("2d")!;
    if (cv.width !== Math.round(box.w * dpr) || cv.height !== Math.round(box.h * dpr)) { cv.width = Math.round(box.w * dpr); cv.height = Math.round(box.h * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw(g, box.w, box.h, s.from, s.to, s.t, palette(), box.w < 520 ? 84 : LEFT, s.hover);
  }, [box]);
  useEffect(() => {
    const el = canvas.current?.parentElement;
    if (!el) return;
    const o = new ResizeObserver(([e]) => setBox({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }));
    o.observe(el);
    return () => o.disconnect();
  }, [tab, !!t, wanted === undefined]); // eslint-disable-line
  const landed = useRef(false);
  useEffect(() => {
    if (!t) return;
    if (!landed.current) { landed.current = true; at.current = index; return; } // the first view does not travel
    const far = Math.abs(at.current - index) > 1.5;
    const dur = still() ? 0 : playing ? Math.min(0.28, 0.8 / speed) : far ? 0.7 : 0.26;
    const tw = gsap.to(at, { current: index, duration: dur, ease: far ? "power3.inOut" : "power2.out" });
    return () => { tw.kill(); };
  }, [index, !!t]); // eslint-disable-line
  const data = st.data;
  useEffect(() => {
    if (!data || !t || !box.w || data.commit !== oid) return;
    const here = pos.get(data.seq) ?? index;
    const since = (seq: number) => { const p = pos.get(seq); return p === undefined ? Math.max(1, Math.round((data.seq - seq) * (t.seq.length / (data.seq + 1)))) : Math.max(0, here - p); };
    const s = scene.current;
    const next = layout(data, box.w, box.h, box.w < 520 ? 84 : LEFT, since, s.to ? s.to : undefined);
    s.from = s.to; s.to = next; s.t = 0;
    const head = document.querySelector("[data-headline]"), quick = playing ? Math.min(0.28, 0.8 / speed) : 0.3;
    const line = gsap.timeline();
    if (still() || !s.from) { s.t = 1; paint(); } else line.to(s, { t: 1, duration: quick, ease: "power2.inOut", onUpdate: paint }, playing ? 0 : 0.08);
    if (!still() && head) line.fromTo(head, { opacity: 0.35, y: 6 }, { opacity: 1, y: 0, duration: quick * 0.8, ease: "power2.out", clearProps: "all" }, 0);
    return () => { line.kill(); s.t = 1; };
  }, [data, box, t, oid]); // eslint-disable-line
  useEffect(paint, [theme, paint]);
  useEffect(() => { document.fonts.ready.then(paint); }, [paint]);

  const c = cd.data?.oid === oid ? cd.data : undefined;
  useEffect(() => { if (c) setFile((f) => c.diff.changes.find((x) => x.path === f?.path) ?? c.diff.changes[0] ?? null); setCell(null); }, [c]);
  const fd = useGet<FileDiff>(tab === "changes" && c && file && c.diff.changes.includes(file) ? `/repos/${repo}/compare/file${qs({ from: c.diff.parent ?? c.oid, to: c.oid, old: file.status === "A" || !c.diff.parent ? undefined : file.old_path ?? file.path, new: file.status === "D" ? undefined : file.path })}` : null);

  if (refs.error || tl.error) return <Problem error={(refs.error ?? tl.error)!} retry={() => { refs.refetch(); tl.refetch(); }} />;
  if (t && q.at && wanted === undefined) return ref !== "*" ? <Skeleton /> : <Empty>This commit is unavailable in the index. <button className="link" onClick={() => go(to(repo, "time"))}>Return to HEAD</button></Empty>;
  if (!t || !oid) return t && !oid ? <Empty>This repository has no commits yet.</Empty> : <Skeleton rows={10} />;
  const local = refs.data!.refs.filter((r) => r.kind !== "tag"), here = st.data?.commit === oid ? st.data : undefined;
  const jump = (day: string) => {
    const target = new Date(`${day}T23:59:59`).getTime() / 1000;
    if (Number.isNaN(target)) return;
    let best = -1;
    t.time.forEach((x, i) => { if (x <= target && (best < 0 || x >= t.time[best])) best = i; });
    setPlaying(false); if (best < 0) return say("There is no commit on or before this day", true); move(best);
  };
  const pickCell = (e: React.MouseEvent) => { const r = canvas.current!.getBoundingClientRect(); return hit(scene.current.to, e.clientX - r.left, e.clientY - r.top); };
  return (
    <div className="flex h-full min-h-0 flex-col max-lg:h-auto">
      <section className="shrink-0 px-5 pt-4" aria-label="Chronoscope">
        <header className="flex flex-wrap items-end gap-x-8 gap-y-1">
          <p className="figure bg-gradient-to-r from-text to-text bg-clip-text text-[40px] max-sm:text-[30px]" data-testid="moment">{date(t.time[index])}</p>
          <div data-headline className="min-w-0 flex-1 basis-80 pb-0.5">
            <h1 className="!text-[19px] !font-medium !tracking-normal [overflow-wrap:anywhere]" data-testid="headline">{c?.summary ?? titles.get(index) ?? <span className="skel inline-block h-5 w-80 max-w-full" />}</h1>
            <p className="flex flex-wrap items-center gap-x-4 text-dim"><span className="flex items-center"><Avatar name={t.authors[t.author[index]]} />{t.authors[t.author[index]]}</span><Hash oid={oid} /><span>{when(t.time[index], c?.date)}</span>{here && <span>{plural(here.total, "file")}, {bytes(here.bytes)}</span>}</p>
          </div>
        </header>
        <div className="well mt-3 h-52 overflow-hidden rounded-xl max-sm:h-44"><Scope t={t} pos={pos} index={index} at={at} pick={(i) => { setPlaying(false); move(i); }} refs={refs.data!.refs} marks={caps.data ?? []} titles={titles} /></div>
        <input type="range" className="mt-1" aria-label="Position in history" aria-valuetext={`Commit ${index + 1} of ${last + 1}`} min={0} max={last} value={index} style={{ "--fill": `${last ? (index / last) * 100 : 100}%` } as React.CSSProperties} onChange={(e) => { setPlaying(false); move(+e.target.value); }} />
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn quiet icon" aria-label="First commit" title="First commit (Home)" disabled={!index} onClick={() => step(-Infinity)}><ChevronFirst size={18} /></button>
          <button className="btn quiet icon" aria-label="Previous commit" title="Previous commit (Left arrow)" disabled={!index} onClick={() => step(-1)}><SkipBack size={16} /></button>
          <button className="btn main w-24" title="Space" onClick={toggle}>{playing ? <><Pause size={15} />Pause</> : <><Play size={15} />Play</>}</button>
          <button className="btn quiet icon" aria-label="Next commit" title="Next commit (Right arrow)" disabled={index >= last} onClick={() => step(1)}><SkipForward size={16} /></button>
          <button className="btn quiet icon" aria-label="Latest commit" title="Latest commit (End)" disabled={index >= last} onClick={() => step(Infinity)}><ChevronLast size={18} /></button>
          <span className="min-w-36 tabular-nums" data-testid="position">Commit {num(index + 1)} of {num(last + 1)}</span>
          {st.isFetching && <Spinner />}
          <div className="ml-auto flex flex-wrap items-center gap-2 max-lg:ml-0 max-lg:w-full [&>label]:shrink-0">
            <label className="flex items-center gap-2 text-dim">Speed<select aria-label="Speed" className="field" value={speed} onChange={(e) => setPref("speed", +e.target.value)}>{SPEEDS.map((s) => <option key={s} value={s}>{s} per second</option>)}</select></label>
            <label className="flex items-center gap-2 text-dim">Date<input aria-label="Date" type="date" className="field" value={isoDay(t.time[index])} min={isoDay(bounds![0])} max={isoDay(bounds![1])} onChange={(e) => jump(e.target.value)} /></label>
            <label className="flex items-center gap-2 text-dim">Branch<select aria-label="Branch" className="field max-w-44" value={ref ?? ""} onChange={(e) => { setPlaying(false); go(to(repo, "time", { ref: e.target.value, line: e.target.value === "*" ? null : q.line })); }}>
              <option value="*">All branches</option>{!refs.data!.head_branch && <option value="HEAD">HEAD (detached)</option>}{local.map((r) => <option key={r.kind + r.name}>{r.name}</option>)}
            </select></label>
            <label className="flex items-center gap-2 text-dim"><input type="checkbox" className="size-4 accent-(--cyan)" checked={mainline} disabled={ref === "*"} onChange={(e) => { setPlaying(false); go(to(repo, "time", { ref: q.ref, line: e.target.checked ? "main" : null })); }} />First parents only</label>
          </div>
        </div>
      </section>
      <div className="mt-2 flex min-h-0 flex-1 border-t border-edge max-lg:flex-col">
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-3 px-4"><Tabs label="Workspace" value={tab} set={setTab} items={[["strata", "Strata"], ["changes", "Changes"]]} />
            {tab === "strata" && <div className="ml-auto flex flex-wrap items-center justify-end gap-x-5 text-[12px] text-dim max-md:hidden"><span className="flex items-center gap-2">Changed just now <span className="h-2 w-20 rounded-sm" style={{ background: "linear-gradient(90deg, var(--cyan), var(--old))" }} /> long ago</span><span className="flex items-center gap-2"><span className="h-3 w-4 border border-dashed border-dim" />{plural(here?.buried ?? 0, "deleted file")}</span></div>}
            <button className={`btn quiet icon max-lg:hidden ${tab === "strata" ? "" : "ml-auto"}`} aria-label={drawer ? "Hide commit details" : "Show commit details"} title={drawer ? "Hide commit details" : "Show commit details"} onClick={() => setPref("drawer", !drawer)}>{drawer ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}</button></div>
          {tab === "strata" ? (
            <div className="relative mx-5 mb-2 min-h-0 flex-1 max-lg:h-[46vh] max-lg:flex-none">
              <canvas ref={canvas} data-testid="strata" data-files={here?.total} data-commit={here?.commit} role="img" className="absolute inset-0 h-full w-full"
                aria-label={`${here?.total ?? 0} files as they stood at this commit, in layers by folder, oldest at the bottom. The Files view lists the same files as text.`}
                onMouseMove={(e) => { const h = pickCell(e); if ((h?.path ?? null) !== scene.current.hover) { scene.current.hover = h?.path ?? null; e.currentTarget.style.cursor = h ? "pointer" : ""; e.currentTarget.title = h ? h.path : ""; paint(); } }}
                onMouseLeave={() => { scene.current.hover = null; paint(); }} onClick={(e) => setCell(pickCell(e))} />
              {!st.data && !st.error && <div className="absolute inset-0"><Skeleton rows={7} h={26} /></div>}
              {st.error && <Problem error={st.error} retry={() => st.refetch()} />}
              <AnimatePresence>
                {cell && (
                  <motion.div initial={{ opacity: 0, y: still() ? 0 : 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} className="glass absolute right-0 top-0 w-80 max-w-full space-y-3 rounded-xl p-4 shadow-(--shadow)">
                    <p className="hash [overflow-wrap:anywhere]">{cell.path}</p>
                    <p className="text-dim">{cell.fossil ? "Deleted before this point. Its last version is still in Git." : `${bytes(cell.size)}. ${cell.touched ? "Changed in this commit." : `Last changed ${plural(Math.max(1, index - (pos.get(cell.last) ?? 0)), "commit")} earlier.`}`}</p>
                    <div className="flex flex-wrap gap-2">
                      {cell.fossil ? <><button className="btn main" onClick={() => go(to(repo, "recovery", { tab: "deleted", path: cell.path }))}>Investigate</button><button className="btn" onClick={() => go(to(repo, "time", { ref: q.ref, at: cell.fossil }))}>Go to the deletion</button></>
                        : <><button className="btn" onClick={() => go(to(repo, "files", { at: oid, path: cell.path }))}>Open file</button><button className="btn" onClick={() => go(to(repo, "lens", { at: oid, path: cell.path }))}>Its life</button><button className="btn" onClick={() => { addPick({ repo, commit: oid, path: cell.path }); say("Added to the recovery list"); }}>Recover this version</button></>}
                      <button className="btn quiet" onClick={() => setCell(null)}>Close</button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : (
            <div className="min-h-0 flex-1 border-t border-edge max-lg:h-[56vh] max-lg:flex-none">
              {!c ? <Skeleton /> : !file ? <Empty>This commit changed no files.</Empty> : fd.error ? <Problem error={fd.error} /> : fd.data ? (
                <div className="flex h-full flex-col"><p className="hash truncate border-b border-edge px-3 py-1.5">{file.path}</p><div className="min-h-0 flex-1"><Diff key={oid + file.path} reveal d={fd.data} repo={repo} from={c.diff.parent} to={c.oid} /></div></div>) : <Skeleton />}
            </div>
          )}
        </section>
        {drawer && (
          <aside className="w-[380px] shrink-0 overflow-auto border-l border-edge bg-panel/60 max-lg:w-full max-lg:border-l-0 max-lg:border-t" aria-label="Commit details">
            {cd.error ? <Problem error={cd.error} retry={() => cd.refetch()} /> : c ? <CommitDetail compact c={c} repo={repo} current={tab === "changes" ? file?.path : undefined} pick={(f) => { setFile(f); setTab("changes"); }} /> : <Skeleton rows={9} />}
          </aside>
        )}
      </div>
    </div>
  );
}
