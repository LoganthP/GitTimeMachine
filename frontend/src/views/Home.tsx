import { useQueryClient } from "@tanstack/react-query";
import { Check, Columns2, RefreshCw, TriangleAlert } from "lucide-react";
import { motion } from "motion/react";
import { useRef, useState } from "react";
import { ApiError, del, get, post, upload, useGet, type Commit, type Config, type Found, type Job, type Repo } from "../api";
import { bytes, date, num, plural } from "../format";
import { useCanvas } from "../parts/canvas";
import { Empty, JobProgress, Modal, Problem, Section, Skeleton, Spinner } from "../parts/ui";
import { countAt, drawRings, rings, type Lives } from "../rings";
import { forget } from "../online";
import { go, say, still, to, touring, useRoute } from "../store";
import { useEffect, useMemo } from "react";

const SOURCE: Record<string, string> = { mounted: "Mounted folder", managed: "Stored here", cloned: "Cloned", bundle: "Imported bundle", sample: "Sample data" };
interface Card { commits: number; branches: number; remote_branches: number; tags: number; people: number; first: number; last: number; bins: number[]; latest: Commit | null; shallow: boolean; detached: boolean; bare: boolean; stale: boolean }

/** The growth of the most recent repository, played once when the page opens. */
function Hero({ repo }: { repo?: Repo }) {
  const l = useGet<Lives>(repo ? `/repos/${repo.id}/lives` : null, { staleTime: 60_000 }), R = useMemo(() => (l.data ? rings(l.data) : null), [l.data]);
  const at = useRef(0);
  const { ref, now } = useCanvas((g, w, h, p) => { if (R) drawRings(g, R, at.current, w / 2, h / 2, Math.min(w, h) / 2 - 18, p); }, [R]);
  useEffect(() => {
    if (!R) return;
    if (still()) { at.current = R.n - 1; now(); return; }
    let raf = 0; const t0 = performance.now(), ms = Math.min(5200, 1400 + R.n * 60);
    const f = (t: number) => { const k = Math.max(0, Math.min(1, (t - t0) / ms)); at.current = (1 - Math.pow(1 - k, 2)) * (R.n - 1); now(); if (k < 1) raf = requestAnimationFrame(f); };
    raf = requestAnimationFrame(f); return () => cancelAnimationFrame(raf);
  }, [R, now]);
  if (!repo) return null;
  return <button className="group relative aspect-square w-full max-w-[min(340px,38vh)] justify-self-center" title={`Watch ${repo.name} grow`} onClick={() => go(to(repo.id, "theater"))}><canvas ref={ref} aria-label={R ? `${repo.name}: ${countAt(R, R.n - 1)} files as growth rings` : repo.name} className="absolute inset-0 h-full w-full" /><span className="absolute inset-x-0 -bottom-2 text-center text-dim group-hover:text-cyan">{repo.name}, watch it grow</span></button>;
}
function Entry({ r, remove, i }: { r: Repo; remove?: () => void; i: number }) {
  const c = useGet<Card>(r.version > 0 ? `/repos/${r.id}/card` : null), d = c.data, top = Math.max(1, ...(d?.bins ?? []));
  const flags = !d ? [] : [d.stale && "New commits since it was read", d.shallow && "Shallow clone", d.detached && "Detached HEAD"].filter((x): x is string => !!x);
  return (
    <motion.li initial={still() ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.24, delay: Math.min(i, 8) * 0.04 }} className="group grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto] items-center gap-x-6 border-t border-edge py-2.5 max-md:grid-cols-[1fr_auto]">
      <button className="min-w-0 text-left" onClick={() => go(to(r.id, "overview"))}><span className="block truncate text-[19px] font-light transition-colors group-hover:text-cyan">{r.name}</span><span className="block truncate text-dim">{SOURCE[r.source]}, {r.location}</span>
        {d ? <span className="mt-1 block truncate text-dim"><span className="text-text">{plural(d.commits, "commit")}</span>, {plural(d.branches, "branch", "branches")}{d.remote_branches > 0 && ` and ${d.remote_branches} remote`}, {plural(d.people, "person", "people")}{d.tags > 0 && `, ${plural(d.tags, "tag")}`}</span> : <span className={`mt-1 block ${r.status === "failed" ? "text-red" : "text-dim"}`}>{r.status === "failed" ? `Reading failed: ${r.error}` : r.status === "indexing" ? "Being read now" : r.version ? " " : "Not read yet"}</span>}</button>
      <div className="min-w-0 max-md:hidden">{d && d.commits > 0 && <><svg viewBox="0 0 192 30" className="h-8 w-full" preserveAspectRatio="none" aria-hidden>{d.bins.map((b, k) => <rect key={k} x={k * 4} width={3} rx={0.6} y={30 - (b ? 3 + (b / top) * 27 : 1)} height={b ? 3 + (b / top) * 27 : 1} fill={b ? `color-mix(in srgb, var(--cyan) ${Math.round((k / 47) * 100)}%, var(--indigo))` : "var(--line)"} />)}</svg><p className="flex justify-between text-[12px] text-dim"><span>{date(d.first)}</span><span>{date(d.last)}</span></p></>}</div>
      <div className="flex items-center gap-2 text-dim">{d && <span className="flex items-center gap-1.5 max-lg:sr-only" title={flags.join(". ") || "Up to date and complete"}>{flags.length ? <><TriangleAlert size={15} className="text-amber" />{flags[0]}</> : <><Check size={15} className="text-green" />Up to date</>}</span>}{remove && <button className="btn quiet" onClick={remove}>Remove</button>}</div>
    </motion.li>
  );
}

export function Home() {
  const qc = useQueryClient(), { q } = useRoute();
  const repos = useGet<Repo[]>("/repos", { refetchInterval: (q) => (q.state.data?.some((r) => r.job) ? 1000 : false) }), cfg = useGet<Config>("/config"), found = useGet<Found[]>("/discover", { staleTime: 0 });
  const [job, setJob] = useState<string | null>(null), [err, setErr] = useState<ApiError | null>(null), [busy, setBusy] = useState(""), after = useRef<"tour" | null>(null);
  const [url, setUrl] = useState(""), [priv, setPriv] = useState(false), [user, setUser] = useState(""), [token, setToken] = useState("");
  const [gone, setGone] = useState<Repo | null>(null), [find, setFind] = useState(q.q ?? "");
  const file = useRef<HTMLInputElement>(null);
  const start = async (what: string, f: () => Promise<{ job: string }>) => { if (busy || job) return; setBusy(what); setErr(null); try { setJob((await f()).job); } catch (e) { setErr(e as ApiError); } finally { setBusy(""); setToken(""); } };
  const finish = (j: Job) => { qc.invalidateQueries(); if (j.status === "done" && j.repo) { setJob(null); if (after.current) { after.current = null; touring.set(0); go(to(j.repo, "time")); } else go(to(j.repo, "overview")); } else if (j.status === "cancelled") { setJob(null); say("Cancelled"); } };
  const tour = async () => { const s = repos.data?.find((r) => r.source === "sample"); if (s?.version) { touring.set(0); go(to(s.id, "time")); return; } after.current = "tour"; start("sample", () => post("/repos/sample")); };
  const fresh = found.data?.filter((f) => !f.registered) ?? [], list = repos.data?.filter((r) => r.name.toLowerCase().includes(find.toLowerCase())) ?? [], some = !!repos.data?.length, online = !!cfg.data?.online;
  const lead = repos.data?.find((r) => r.version > 0 && r.source !== "sample") ?? repos.data?.find((r) => r.version > 0);
  return (
    <div className="page space-y-8">
      <header className="grid items-center gap-8 lg:grid-cols-[1.25fr_1fr]">
        <div className="space-y-5"><h1 className="max-w-[15ch] !text-[clamp(34px,4.4vw,58px)] !font-extralight !leading-[1.02] !tracking-[-0.045em]">Travel through the evolution of code</h1>
          <p className="max-w-[54ch] text-[16px] text-dim">Open a Git repository to replay its history, compare any two versions, and bring back files that were deleted. {cfg.data?.online ? "Clone one from its address, or upload it as a file." : "It runs on your own computer and sends your code nowhere."}</p>
          {cfg.data?.sample && <div className="flex flex-wrap gap-2"><button className={`btn ${some ? "" : "main"}`} disabled={!!busy || !!job} onClick={tour}>Take the tour</button>{!repos.data?.some((r) => r.source === "sample") && <button className="btn" disabled={!!busy || !!job} onClick={() => start("sample", () => post("/repos/sample"))}>Open the sample repository</button>}{(repos.data?.length ?? 0) > 1 && <button className="btn" onClick={() => go("/pair")}><Columns2 size={15} />Compare two repositories</button>}</div>}</div>
        <Hero repo={lead} />
      </header>
      {(job || err) && <div className="well rounded-xl p-5" data-testid="job">{job ? <JobProgress key={job} id={job} done={finish} /> : err && <Problem error={err} />}{job && <button className="link mt-2" onClick={() => setJob(null)}>Close this and let it run</button>}</div>}
      <Section title="Repositories" side={(repos.data?.length ?? 0) > 5 && <input className="field w-56" type="search" aria-label="Find a repository" placeholder="Find a repository" value={find} onChange={(e) => setFind(e.target.value)} />}>
        {repos.error ? <Problem error={repos.error} retry={() => repos.refetch()} /> : !repos.data ? <Skeleton rows={4} h={30} /> : !some ? <div className="well rounded-xl"><Empty>No repositories yet. Import one from your mounted folder, clone one, or take the tour with the sample project.</Empty></div>
          : <ul data-testid="repos">{list.map((r, i) => <Entry key={r.id} r={r} i={i} remove={cfg.data?.read_only || (cfg.data?.online && r.source === "sample") ? undefined : () => setGone(r)} />)}{!list.length && <Empty>No repository has that name.</Empty>}</ul>}
      </Section>
      {cfg.data?.read_only ? <div className="well rounded-xl p-5" data-testid="demo"><h2>This is an online demo</h2><p className="mt-1 max-w-[70ch] text-dim">Look at everything as much as you like. Nothing you do is saved, and repositories cannot be added here. For your own, run GitTimeMachine on your computer.</p></div> :
      <div className={`grid gap-x-8 gap-y-6 ${online ? "lg:grid-cols-2" : "lg:grid-cols-3"}`}>
        {!online && <Section title="From your mounted folder" side={<button className="btn quiet" onClick={() => found.refetch()}><RefreshCw size={14} className={found.isFetching ? "animate-spin" : ""} />Rescan</button>}>
          {found.error ? <Problem error={found.error} /> : !found.data ? <Skeleton rows={3} /> : fresh.length ? <ul className="max-h-96 overflow-auto">{fresh.map((f) => <li key={f.key} className="flex items-center gap-3 border-t border-edge py-2"><span className="min-w-0 flex-1"><span className="block truncate">{f.name}</span><span className="block truncate text-[12.5px] text-dim">{f.location}{f.bare && ", bare"}</span></span><button className="btn" disabled={!!busy || !!job} onClick={() => start(f.key, () => post("/repos", { key: f.key }))}>{busy === f.key && <Spinner />}Import</button></li>)}</ul>
            : <p className="text-dim">{found.data.length ? "Every repository found there is already in the list." : "No repositories found. Set GTM_REPOS_DIR in .env to the folder that holds your repositories, then restart. Folders are searched four levels deep."}</p>}</Section>}
        <Section title="From a Git server">
          {cfg.data && !cfg.data.allow_clone ? <p className="text-dim">Cloning is switched off on this server.</p> : <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); start("clone", () => post("/repos/clone", { url, ...(priv ? { username: user, token } : {}) })); }}>
            <input className="field w-full" required type="url" aria-label="Repository address" placeholder="https://github.com/owner/project.git" value={url} onChange={(e) => setUrl(e.target.value)} />
            {!online && <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-(--cyan)" checked={priv} onChange={(e) => { setPriv(e.target.checked); setToken(""); }} />This repository is private</label>}
            {priv && <div className="space-y-2"><input className="field w-full" aria-label="User name" placeholder="User name (optional for GitHub tokens)" autoComplete="off" value={user} onChange={(e) => setUser(e.target.value)} /><input className="field w-full" type="password" required aria-label="Access token" placeholder="Access token" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /><p className="text-dim">The token is used once for this clone, kept in memory only and never written to disk. Use a token that can only read.</p></div>}
            <button className="btn main" disabled={!!busy || !!job || !url}>{busy === "clone" && <Spinner />}{busy === "clone" && online ? "Fetching and reading" : "Clone"}</button><p className="text-dim">{online ? "Public repositories only, over HTTPS," : "HTTPS only,"} up to {cfg.data ? bytes(cfg.data.max_clone_mb * 1048576) : "the limit"}. Submodules are not fetched.</p></form>}</Section>
        <Section title="From a file"><p className="mb-3 text-dim">A Git bundle carries the full history in one file. Make one with <span className="hash text-text">git bundle create project.bundle --all</span>. A ZIP works too when the bundle or the project's hidden .git folder is in it. The ZIP that GitHub offers has no history; clone the address instead.{online && cfg.data && ` Up to ${bytes(cfg.data.max_upload_mb * 1048576)} of history.`}</p>
          <input ref={file} type="file" className="sr-only" tabIndex={-1} aria-label="Bundle or ZIP file" accept=".bundle,.zip" onChange={(e) => { const f = e.target.files?.[0]; if (f) start("upload", () => upload(f, cfg.data)); e.target.value = ""; }} /><button className="btn" disabled={!!busy || !!job} onClick={() => file.current?.click()}>{busy === "upload" && <Spinner />}Choose a bundle or ZIP</button></Section>
        {online && <p className="max-w-[90ch] text-dim lg:col-span-2" data-testid="online">Your list, your notes and the files you upload are kept in this browser, and only you see them. The server keeps a copy for a short while to read the history, and fetches it again when it needs to, so the first page after a break can take a few seconds. For private repositories, run GitTimeMachine on your own computer.</p>}
      </div>}
      {gone && <Modal title={`Remove ${gone.name}?`} close={() => setGone(null)}><Removal r={gone} online={online} close={() => setGone(null)} /></Modal>}
    </div>
  );
}
function Removal({ r, online, close }: { r: Repo; online: boolean; close: () => void }) {
  const qc = useQueryClient(), [n, setN] = useState<number | null>(null);
  useEffect(() => { Promise.all([get<unknown[]>(`/repos/${r.id}/saved`), get<unknown[]>(`/repos/${r.id}/capsules`)]).then(([a, b]) => setN(a.length + b.length)).catch(() => setN(0)); }, [r.id]);
  return <div className="space-y-4 p-5"><p>{online ? "This repository leaves your list in this browser. You can add it again." : `GitTimeMachine forgets this repository and its index. The files in ${r.location} stay where they are, and you can import it again.`}</p>
    {!!n && <p className="text-amber">{num(n)} saved {n === 1 ? "item" : "items"} (capsules, places, investigations, storyboards) belong to it and will be deleted.</p>}{!online && <p className="text-dim">The recovery log is kept.</p>}
    <div className="flex gap-2"><button className="btn warn" onClick={async () => { try { await del(`/repos/${r.id}`); if (online) await forget(r.id); say(`${r.name} removed`); } catch (e) { say((e as Error).message, true); } close(); qc.invalidateQueries(); }}>Remove from list</button><button className="btn" onClick={close}>Keep</button></div></div>;
}
