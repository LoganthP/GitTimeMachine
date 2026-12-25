import { Player } from "@remotion/player";
import { canRenderMediaOnWeb, renderMediaOnWeb } from "@remotion/web-renderer";
import { useEffect, useMemo, useRef, useState } from "react";
import { useGet, type Refs, type Repo } from "../api";
import { bytes, date, num, plural } from "../format";
import { FPS, frames, JourneyFilm, type FilmProps } from "../film";
import { palette, usePaletteKey } from "../parts/canvas";
import { Problem, save, Segments, Skeleton } from "../parts/ui";
import type { Lives } from "../rings";
import { go, say, to, useRoute } from "../store";
import type { Scene } from "./Storyboard";
import { milestones } from "./Theater";

const SHAPES = { "16:9": [1920, 1080], "9:16": [1080, 1920], "1:1": [1080, 1080] } as const;
type Shape = keyof typeof SHAPES;
type Format = { container: "mp4" | "webm"; codec: "h264" | "vp9" | "vp8" };
export function Journey({ repo: { id, name } }: { repo: Repo }) {
  const { q } = useRoute(), theme = usePaletteKey(), refs = useGet<Refs>(`/repos/${id}/refs`), l = useGet<Lives>(`/repos/${id}/lives${q.ref ? `?ref=${encodeURIComponent(q.ref)}` : ""}`, { staleTime: 60_000 }), whole = l.data;
  const board = useMemo(() => { if (!q.scenes) return null; try { const b = JSON.parse(sessionStorage.getItem("gtm.scenes") ?? "null") as { repo: string; title: string; scenes: Scene[] } | null; return b?.repo === id ? b : null; } catch { return null; } }, [q.scenes, id]);
  const [title, setTitle] = useState(board?.title ?? name), [seconds, setSeconds] = useState(18), [shape, setShape] = useState<Shape>("16:9"), [size, setSize] = useState(1), [authors, setAuthors] = useState(true), [scenes, setScenes] = useState(true), [until, setUntil] = useState<number | null>(null);
  const [formats, setFormats] = useState<Format[] | null>(null), [fmt, setFmt] = useState(0), [job, setJob] = useState<{ done: number; at: number } | null>(null), [film, setFilm] = useState<{ url: string; blob: Blob; file: string } | null>(null), [err, setErr] = useState(""), stop = useRef<AbortController | null>(null);
  const L = useMemo(() => (whole && until !== null ? { ...whole, commits: whole.commits.slice(0, until + 1), events: whole.events.slice(0, until + 1), paths: whole.paths.map((p) => (p[2] > until ? [p[0], p[1], -1, p[3]] : p) as Lives["paths"][0]) } : whole), [whole, until]);
  const stops = useMemo(() => { if (!L || !refs.data || !scenes) return []; if (board) { const at = new Map(L.commits.map((c, i) => [c.oid, i])); return board.scenes.flatMap((s) => { const pos = at.get(s.oid); return pos === undefined ? [] : [{ pos, caption: s.caption }]; }).sort((a, b) => a.pos - b.pos); } return milestones(L, new Map(refs.data.refs.filter((r) => r.kind === "tag").map((r) => [r.oid, r.name])), 8).map(([pos, caption]) => ({ pos, caption })); }, [L, refs.data, scenes, board]);
  const [w, h] = SHAPES[shape].map((x) => Math.round((x * size) / 2) * 2), n = L?.commits.length ?? 0, total = L ? frames(n, stops, seconds) : 1;
  const props = useMemo<FilmProps | null>(() => (L ? { lives: L, title, stops, seconds, authors, colors: palette() } : null), [L, title, stops, seconds, authors, theme]);
  // Ask the browser what it can encode instead of assuming.
  useEffect(() => { let off = false; (async () => { const ok: Format[] = []; for (const f of [{ container: "mp4", codec: "h264" }, { container: "webm", codec: "vp9" }, { container: "webm", codec: "vp8" }] as Format[]) { try { if ((await canRenderMediaOnWeb({ container: f.container, videoCodec: f.codec, width: w, height: h, muted: true })).canRender) ok.push(f); } catch { /* not supported */ } } if (!off) { setFormats(ok); setFmt(0); } })(); return () => { off = true; }; }, [w, h]);
  useEffect(() => { setFilm((f) => { if (f) URL.revokeObjectURL(f.url); return null; }); }, [props, w, h]);
  useEffect(() => () => stop.current?.abort(), []);
  if (l.error) return <Problem error={l.error} retry={() => l.refetch()} />;
  if (!whole || !props || !L) return <Skeleton rows={10} />;
  const render = async () => {
    const f = formats![fmt], c = new AbortController(); stop.current = c; setErr(""); setFilm(null); setJob({ done: 0, at: performance.now() });
    try {
      await document.fonts.ready;
      const r = await renderMediaOnWeb({ composition: { id: "journey", component: JourneyFilm, width: w, height: h, fps: FPS, durationInFrames: total, defaultProps: props }, inputProps: props, container: f.container, videoCodec: f.codec, muted: true, signal: c.signal, videoBitrate: "high", logLevel: "error", licenseKey: "free-license", onProgress: (p) => setJob((j) => (j ? { ...j, done: p.encodedFrames } : j)) } as Parameters<typeof renderMediaOnWeb>[0]);
      const blob = await r.getBlob(); setFilm({ blob, url: URL.createObjectURL(blob), file: `${name}-journey-${shape.replace(":", "x")}.${f.container}` }); say("The film is ready");
    } catch (e) { if (c.signal.aborted) say("Rendering cancelled"); else setErr((e as Error).message); } finally { setJob(null); }
  };
  const left = job && job.done > 8 ? Math.ceil(((performance.now() - job.at) / job.done) * (total - job.done) / 1000) : null, row = "block space-y-1.5";
  return (
    <div className="page grid items-start gap-x-8 gap-y-8 lg:grid-cols-[minmax(0,1fr)_320px]">
      <section className="space-y-4 lg:order-none"><h1>{board ? "Your storyboard as a film" : "The history as a film"}</h1>
        <div className="well mx-auto overflow-hidden rounded-2xl" style={{ maxWidth: `calc(66vh * ${w / h})` }} inert={!!job}><Player component={JourneyFilm} inputProps={props} durationInFrames={total} fps={FPS} compositionWidth={w} compositionHeight={h} controls loop acknowledgeRemotionLicense numberOfSharedAudioTags={0} initiallyMuted style={{ width: "100%" }} /></div>
        <p className="text-dim">{(total / FPS).toFixed(0)} seconds, {w} × {h}, {num(total)} frames. Preview and film come from the same drawing code and the real changes of {plural(n, "commit")}.</p>
        {job && <div className="space-y-2" data-testid="render"><div className="flex items-center justify-between gap-4"><span>Rendering frame {num(job.done)} of {num(total)}{left !== null && <span className="text-dim">, about {left} s left</span>}</span><button className="btn" onClick={() => stop.current?.abort()}>Cancel</button></div><div className="h-1.5 overflow-hidden rounded bg-raise" role="progressbar" aria-label="Rendering" aria-valuenow={Math.round((job.done / total) * 100)}><div className="h-full bg-gradient-to-r from-indigo to-cyan transition-[width]" style={{ width: `${(job.done / total) * 100}%` }} /></div></div>}
        {err && <p role="alert" className="text-red">The film could not be rendered: {err}. Try a smaller size or the other format.</p>}
        {film && <div className="space-y-3" data-testid="film"><h2>Finished film</h2><video src={film.url} controls className="mx-auto max-h-[60vh] rounded-xl" /><button className="btn main" onClick={() => save(film.file, film.blob, film.blob.type)}>Download {film.file.split(".").pop()!.toUpperCase()}, {bytes(film.blob.size)}</button></div>}</section>
      <fieldset disabled={!!job} className="space-y-5 lg:sticky lg:top-6"><legend className="sr-only">Film settings</legend>
        <label className={row}><span>Title</span><input className="field w-full" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <div className={row}><span>Shape</span><Segments label="Shape" value={shape} set={setShape} items={[["16:9", "16:9"], ["9:16", "9:16"], ["1:1", "1:1"]]} /></div>
        <label className={row}><span>Main part: {seconds} seconds</span><input type="range" min={6} max={90} value={seconds} style={{ "--fill": `${((seconds - 6) / 84) * 100}%` } as React.CSSProperties} onChange={(e) => setSeconds(+e.target.value)} /></label>
        <label className={row}><span>Branch</span><select className="field w-full" value={q.ref ?? ""} onChange={(e) => { setUntil(null); go(to(id, "journey", { ref: e.target.value }), true); }}><option value="">{refs.data?.head_branch ?? "HEAD"}</option>{refs.data?.refs.filter((r) => !r.head).map((r) => <option key={r.kind + r.name}>{r.name}</option>)}</select></label>
        <label className={row}><span>Ends at {date(whole.commits[until ?? whole.commits.length - 1].time)}</span><input type="range" min={0} max={whole.commits.length - 1} value={until ?? whole.commits.length - 1} aria-label="Last commit in the film" style={{ "--fill": `${((until ?? whole.commits.length - 1) / Math.max(1, whole.commits.length - 1)) * 100}%` } as React.CSSProperties} onChange={(e) => setUntil(+e.target.value === whole.commits.length - 1 ? null : +e.target.value)} /></label>
        <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-(--cyan)" checked={scenes} onChange={(e) => setScenes(e.target.checked)} />Pause at {board ? "the storyboard's scenes" : "milestones"}</label>
        <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-(--cyan)" checked={authors} onChange={(e) => setAuthors(e.target.checked)} />Show names of authors</label>
        <label className={row}><span>Size</span><select className="field w-full" value={size} onChange={(e) => setSize(+e.target.value)}><option value={1}>Full HD</option><option value={0.6667}>HD, renders faster</option><option value={0.4}>Small preview</option></select></label>
        {formats && formats.length > 0 && <label className={row}><span>Format</span><select className="field w-full" value={fmt} onChange={(e) => setFmt(+e.target.value)}>{formats.map((f, i) => <option key={f.codec} value={i}>{f.container === "mp4" ? "MP4 (H.264), plays everywhere" : `WebM (${f.codec.toUpperCase()})`}</option>)}</select></label>}
        {formats && !formats.length ? <p className="text-amber">This browser cannot encode video. Use a current version of Chrome, Edge or Firefox.</p> : <button className="btn main w-full" disabled={!formats || !!job} onClick={render}>Render film</button>}
        <p className="text-dim">Rendered in this browser with Remotion. Nothing is uploaded. The film uses the theme you are in now.{!board && <> For your own choice of scenes, start from a <button className="link" type="button" onClick={() => go(to(id, "storyboard"))}>storyboard</button>.</>}</p></fieldset>
    </div>
  );
}
