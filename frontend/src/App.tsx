import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { ChevronDown, Columns2, Monitor, Moon, NotebookPen, Search, Settings as Cog, Sun } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Component, lazy, Suspense, useEffect, useState, type ComponentType, type ReactNode } from "react";
import { ApiError, get, post, qs, useGet, type Job, type Refs, type Repo, type Timeline } from "./api";
import { GROUPS, groupOf, MOMENT, NAMES } from "./nav";
import { Back, Crumbs } from "./parts/Crumbs";
import { describe, Notebook } from "./parts/Notebook";
import { Palette } from "./parts/Palette";
import { Rail } from "./parts/Rail";
import { Tour } from "./parts/Tour";
import { Empty, JobProgress, Modal, Problem, Skeleton, Toasts, useOutside } from "./parts/ui";
import { addLately, go, resume, say, setPref, setTheme, still, to, touring, useBasket, useKeys, usePrefs, useRoute, useTouring } from "./store";
import { Home } from "./views/Home";
import { Overview } from "./views/Overview";

type V = ComponentType<{ repo: Repo }>;
const page = (f: () => Promise<Record<string, unknown>>, name: string): V => { const v = lazy(() => f().then((m) => ({ default: m[name] as V }))) as unknown as V & { load?: () => void }; v.load = () => void f().catch(() => undefined); return v; };
/** Fetches the code of a view before it is needed, so that a tab opens without an empty moment. */
const ready = (view: string) => (VIEWS[view] as { load?: () => void } | undefined)?.load?.();
const VIEWS: Record<string, V> = {
  overview: Overview,
  time: page(() => import("./views/TimeMachine"), "TimeMachine"), theater: page(() => import("./views/Theater"), "Theater"),
  graph: page(() => import("./views/Graph"), "Graph"), observatory: page(() => import("./views/Observatory"), "Observatory"), constellation: page(() => import("./views/Constellation"), "Constellation"), branches: page(() => import("./views/Branches"), "Branches"), commits: page(() => import("./views/Commits"), "Commits"),
  files: page(() => import("./views/Files"), "Files"), lens: page(() => import("./views/Lens"), "Lens"), impact: page(() => import("./views/Impact"), "Impact"), compare: page(() => import("./views/Compare"), "Compare"), since: page(() => import("./views/Since"), "Since"),
  analytics: page(() => import("./views/Evolution"), "Evolution"), architecture: page(() => import("./views/Architecture"), "Architecture"), health: page(() => import("./views/Health"), "Health"),
  recovery: page(() => import("./views/Recovery"), "Recovery"),
  capsules: page(() => import("./views/Capsules"), "Capsules"), storyboard: page(() => import("./views/Storyboard"), "Storyboard"), journey: page(() => import("./views/Journey"), "Journey"), reports: page(() => import("./views/Reports"), "Reports"),
};
const Settings = lazy(() => import("./views/Settings").then((m) => ({ default: m.Settings })));
const Pair = lazy(() => import("./views/Pair").then((m) => ({ default: m.Pair })));
/** Views that fill the window and scroll inside; the others scroll as a page. */
/** The view each area was left on, for as long as the page is open. */
const LAST: Record<string, string> = {};
const FULL = new Set(["time", "theater", "graph", "observatory", "constellation", "commits", "files", "compare", "recovery", "architecture"]);

class Catch extends Component<{ children: ReactNode }, { e: Error | null }> {
  state = { e: null as Error | null };
  static getDerivedStateFromError(e: Error) { return { e }; }
  render() { return this.state.e ? <Problem error={new ApiError(`This view stopped working: ${this.state.e.message}`, "Your repository is not affected.", 0)} retry={() => this.setState({ e: null })} /> : this.props.children; }
}
export const Link = ({ href, children, className, current, label, title, soon }: { href: string; children: ReactNode; className?: string; current?: boolean; label?: string; title?: string; soon?: () => void }) => <a href={href} onPointerEnter={soon} onFocus={soon} title={title} aria-label={label} aria-current={current ? "page" : undefined} className={className} onClick={(e) => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); go(href); }}>{children}</a>;

/** Starts a refresh and follows it to the end, however short it is, so every view shows the new history. */
export async function refreshRepo(qc: QueryClient, id: string, body: object = {}, path = "refresh") {
  const { job } = await post<{ job: string }>(`/repos/${id}/${path}`, body);
  void qc.invalidateQueries({ queryKey: ["/repos"] });
  const follow = async () => {
    for (;;) {
      const j = await get<Job>(`/jobs/${job}`);
      if (j.status !== "running") { await qc.invalidateQueries(); say(j.status === "done" ? "History refreshed" : (j.error ?? "Refresh stopped"), j.status !== "done"); return; }
      await new Promise((r) => setTimeout(r, 300));
    }
  };
  follow().catch((e: Error) => say(e.message, true));
}

function RepoMenu({ repo, repos }: { repo: Repo; repos: Repo[] }) {
  const [open, setOpen] = useState(false), [fetching, setFetching] = useState(false), [user, setUser] = useState(""), [token, setToken] = useState("");
  const ref = useOutside(() => setOpen(false)), qc = useQueryClient();
  const refresh = async (body: object = {}) => { setOpen(false); setToken(""); try { await refreshRepo(qc, repo.id, body); setFetching(false); } catch (e) { say((e as Error).message, true); } };
  const item = "flex w-full items-center px-4 py-2 text-left hover:bg-raise", others = repos.filter((r) => r.id !== repo.id);
  return (
    <div ref={ref} className="relative min-w-0">
      <button className="btn quiet max-w-52" aria-expanded={open} aria-label={`Repository: ${repo.name}`} onClick={() => setOpen(!open)}><span className="truncate font-semibold">{repo.name}</span><ChevronDown size={14} className="shrink-0" /></button>
      {open && <motion.div initial={still() ? false : { opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.15 }} className="panel absolute left-0 z-40 mt-1 w-72 py-1 shadow-(--shadow)">
        <button className={item} onClick={() => refresh()}>Refresh history</button>{repo.source === "cloned" && <button className={item} onClick={() => { setOpen(false); setFetching(true); }}>Fetch from server</button>}
        <div className="my-1 border-t border-line" />{others.slice(0, 8).map((r) => <button key={r.id} className={item} onClick={() => { setOpen(false); go(to(r.id, "overview")); }}><span className="truncate">{r.name}</span></button>)}
        {others.length > 0 && <button className={item} onClick={() => { setOpen(false); go(`/pair${qs({ a: repo.id, b: others[0].id })}`); }}><Columns2 size={15} className="mr-2 text-indigo" />Compare with another repository</button>}
        <button className={item} onClick={() => { setOpen(false); go("/repositories"); }}>All repositories</button></motion.div>}
      {fetching && <Modal title={`Fetch ${repo.name}`} close={() => { setToken(""); setFetching(false); }}><form className="space-y-3 p-5" onSubmit={(e) => { e.preventDefault(); refresh({ fetch: true, username: user || undefined, token: token || undefined }); }}><p>Gets new commits from <span className="hash">{repo.origin}</span></p><p className="text-dim">For a private repository, enter a read-only token. It is used once and never stored.</p><input className="field w-full" aria-label="User name" placeholder="User name (optional)" autoComplete="off" value={user} onChange={(e) => setUser(e.target.value)} /><input className="field w-full" type="password" aria-label="Access token" placeholder="Access token (private repositories only)" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /><button className="btn main">Fetch</button></form></Modal>}
    </div>
  );
}

function Workspace({ repo, view }: { repo: Repo; view: string }) {
  const qc = useQueryClient(), { q } = useRoute(), p = usePrefs(), ready = repo.version > 0;
  const refs = useGet<Refs>(ready ? `/repos/${repo.id}/refs` : null, { refetchInterval: 30_000 });
  const m = MOMENT[view];
  const tl = useGet<Timeline>(m && refs.data?.head ? `/repos/${repo.id}/timeline?ref=HEAD` : null);
  // Expressions such as main~3 are resolved by Git itself.
  const odd = m?.key ? q[m.key] : undefined, other = useGet<{ oid: string }>(odd && odd !== "HEAD" && refs.data && !/^[0-9a-f]{40}$/.test(odd) && !refs.data.refs.some((r) => r.name === odd) ? `/repos/${repo.id}/commits/${encodeURIComponent(odd)}` : null);
  useEffect(() => { post(`/repos/${repo.id}/open`).catch(() => undefined); }, [repo.id]);
  const again = () => refreshRepo(qc, repo.id).catch((e) => say(e.message, true));
  if (repo.job && !ready) return <div className="mx-auto max-w-xl space-y-4 p-10"><h1>Reading {repo.name}</h1><p className="text-dim">The first visit reads every commit once. Later visits only read what is new.</p><JobProgress key={repo.job} id={repo.job} done={() => qc.invalidateQueries()} /></div>;
  if (!ready) return <div className="mx-auto max-w-xl space-y-4 p-10"><h1>{repo.name} is not ready</h1><p className="text-dim">{repo.status === "failed" ? repo.error : "Indexing was stopped before it finished. It continues where it left off."}</p><button className="btn main" onClick={again}>{repo.status === "failed" ? "Try again" : "Continue indexing"}</button></div>;
  if (refs.error) return <Problem error={refs.error} retry={() => refs.refetch()} />;
  const none = refs.data && !refs.data.head && !refs.data.refs.length, full = FULL.has(view), Page = VIEWS[view];
  // Branch and tag names are resolved here, so that the rail can always mark the real commit.
  const raw = m?.key ? q[m.key] : undefined, at = !raw ? (m?.key === "at" ? (refs.data?.head ?? null) : null) : /^[0-9a-f]{40}$/.test(raw) ? raw : raw === "HEAD" ? (refs.data?.head ?? null) : (refs.data?.refs.find((r) => r.name === raw)?.oid ?? other.data?.oid ?? null);
  const pick = (oid: string) => { if (!m) return; if (!m.key) return go(to(repo.id, "time", { at: oid })); const { file: _f, from_day: _d, ...rest } = q; go(to(repo.id, view, { ...rest, [m.key]: oid }), true); };
  return (
    <div className="flex h-full min-h-0 flex-col">
      {repo.job && <div className="border-b border-line bg-panel px-5 py-2"><JobProgress key={repo.job} id={repo.job} done={() => qc.invalidateQueries()} /></div>}
      {!repo.job && refs.data?.stale && <p className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-1.5 text-amber" role="status">This repository has changed since it was indexed.<button className="btn" onClick={again}>Refresh history</button></p>}
      {refs.data?.shallow && view === "overview" && <p className="border-b border-line px-5 py-2 text-amber">This is a shallow clone. Older commits are missing, so counts and file histories start at its first commit.</p>}
      <motion.div key={view} initial={still() ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }} className={`relative min-h-0 flex-1 ${full && view !== "time" ? "overflow-hidden" : "overflow-auto"}`}>
        <Catch key={view + repo.id}><Suspense fallback={<Skeleton rows={10} />}>
          {none ? <Empty>{repo.name} has no commits yet. Make one, then choose Refresh history.</Empty> : Page ? <Page key={repo.id} repo={repo} /> : <Empty>There is no such view. <button className="link" onClick={() => go(to(repo.id, "overview"))}>Open the overview</button></Empty>}
        </Suspense></Catch>
      </motion.div>
      {m && p.rail && tl.data && tl.data.oid.length > 1 && refs.data && !none && <Rail t={tl.data} refs={refs.data.refs} at={at} label={m.label} pick={pick} />}
    </div>
  );
}

export function App() {
  const r = useRoute(), p = usePrefs(), tour = useTouring();
  const repos = useGet<Repo[]>("/repos", { refetchInterval: (q) => (q.state.data?.some((x) => x.job) ? 1000 : false) });
  const repo = repos.data?.find((x) => x.id === r.repo), group = groupOf(r.view);
  const [palette, setPalette] = useState(false), [notes, setNotes] = useState(false);
  const picks = useBasket(r.repo).length;
  if (repo && group) LAST[repo.id + group.id] = r.view;
  useEffect(() => { if (repo && r.view === "compare" && r.q.from && r.q.to) addLately(repo.id, to(repo.id, "compare", { from: r.q.from, to: r.q.to }), "comparison"); }, [repo?.id, r.view, r.q.from, r.q.to]); // eslint-disable-line
  useEffect(() => { const f = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((x) => !x); } }; addEventListener("keydown", f); return () => removeEventListener("keydown", f); }, []);
  const jump = (i: number) => () => { const g = GROUPS[i]; if (repo && g) go(g === group ? to(repo.id, g.views[(g.views.findIndex((v) => v[0] === r.view) + 1) % g.views.length][0]) : resume(repo.id, LAST[repo.id + g.id] ?? g.views[0][0])); };
  useEffect(() => { if (!group) return; const t = setTimeout(() => group.views.forEach((v) => ready(v[0])), 1200); return () => clearTimeout(t); }, [group]);
  useKeys({ "1": jump(0), "2": jump(1), "3": jump(2), "4": jump(3), "5": jump(4), "6": jump(5), "/": () => setPalette(true), "?": () => go("/settings"), b: () => repo && setNotes((x) => !x) });
  useEffect(() => { document.title = repo ? `${repo.name}: ${NAMES[r.view] ?? ""} | GitTimeMachine` : "GitTimeMachine"; }, [repo, r.view]);
  const next = p.theme === "dark" ? "light" : p.theme === "light" ? "system" : "dark", T = p.theme === "dark" ? Moon : p.theme === "light" ? Sun : Monitor;
  useEffect(() => { [...document.querySelectorAll<HTMLElement>("nav [aria-current]")].filter((e) => e.offsetWidth).forEach((e) => { const n = e.closest("nav")!; n.scrollLeft = e.offsetLeft - n.offsetLeft - n.clientWidth / 2 + e.offsetWidth / 2; }); }, [r.view, !!repo]); // eslint-disable-line
  return (
    <div className="ambient flex h-full flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-panel focus:p-3">Skip to content</a>
      <header className="glass z-30 shrink-0">
        <div className="flex h-12 items-center gap-x-1 px-3">
          <Link href={!r.page || r.page === "repositories" ? "/" : "/repositories"} label={!r.page || r.page === "repositories" ? "GitTimeMachine, start page" : "GitTimeMachine, all repositories"} className="flex h-12 shrink-0 items-center gap-2 pr-1 font-semibold"><img src="/icon.svg" alt="" className="size-7" /><span className={repo ? "max-2xl:sr-only" : ""}>GitTimeMachine</span></Link>
          {repo && repos.data && <RepoMenu key={repo.id} repo={repo} repos={repos.data} />}
          {repo && <nav aria-label="Areas" className="ml-1 flex min-w-0 items-center overflow-x-auto max-lg:hidden">{GROUPS.map((g) => <Link key={g.id} href={g === group ? to(repo.id, g.views[0][0]) : resume(repo.id, LAST[repo.id + g.id] ?? g.views[0][0])} current={g === group} title={`${g.views.map((v) => v[1]).join(", ")} (${GROUPS.indexOf(g) + 1})`} soon={() => ready(LAST[repo.id + g.id] ?? g.views[0][0])} className={`relative flex h-12 shrink-0 items-center px-3 transition-colors ${g === group ? "text-text" : "text-dim hover:text-text"}`}>{g.name}{g.id === "recover" && picks > 0 && <span className="ml-1.5 rounded bg-cyan px-1.5 text-[11px] font-semibold text-(--on-accent)" title="Files waiting to be recovered">{picks}</span>}{g === group && <motion.span layoutId="area" transition={{ duration: still() ? 0 : 0.24 }} className="absolute inset-x-3 bottom-0 h-0.5 rounded bg-gradient-to-r from-indigo to-cyan" />}</Link>)}</nav>}
          <div className="ml-auto flex shrink-0 items-center gap-1"><button className="btn text-dim" aria-label="Search and commands" onClick={() => setPalette(true)}><Search size={15} /><span className="max-xl:hidden">Search</span><kbd className="hash ml-3 text-[11px] max-xl:hidden">Ctrl K</kbd></button>
            {repo && <button data-testid="notebook-button" className="btn quiet icon" aria-label="Notebook" title="Notebook (B)" aria-pressed={notes} onClick={() => setNotes(!notes)}><NotebookPen size={17} /></button>}
            <button className="btn quiet icon" aria-label={`Theme: ${p.theme}. Switch to ${next}`} title={`Theme: ${p.theme}. Switch to ${next}`} onClick={(e) => setTheme(next, e)}><T size={17} /></button><Link href="/settings" label="Settings" className="btn quiet icon"><Cog size={17} /></Link></div>
        </div>
        {repo && <div className="flex h-9 items-center gap-1 border-t border-edge px-3"><Back repo={repo} /><nav aria-label="Views" className="flex min-w-0 items-center gap-1 overflow-x-auto max-lg:flex-1 lg:shrink-0">
          {(group ? [group] : []).flatMap((g) => g.views).map(([v, n, says]) => <Link key={v} href={v === r.view ? to(repo.id, v) : resume(repo.id, v)} current={v === r.view} soon={() => ready(v)} title={says} className={`shrink-0 rounded-md px-2.5 py-1 max-lg:hidden ${v === r.view ? "bg-raise text-text" : "text-dim hover:text-text"}`}>{n}</Link>)}
          {/* On narrow screens there is no room for two levels, so every view is in one scrolling row. */}
          {GROUPS.flatMap((g) => g.views).map(([v, n]) => <Link key={v} href={v === r.view ? to(repo.id, v) : resume(repo.id, v)} current={v === r.view} className={`shrink-0 rounded-md px-2.5 py-1 lg:hidden ${v === r.view ? "bg-raise text-text" : "text-dim"}`}>{n}</Link>)}
        </nav><Crumbs repo={repo} view={r.view} q={r.q} /></div>}
      </header>
      <div className="relative min-h-0 flex-1">
        <main id="main" className={`absolute inset-0 ${repo ? "overflow-hidden" : "overflow-auto"}`}><Suspense fallback={<Skeleton rows={10} />}>
          {r.page === "settings" ? <Settings /> : r.page === "pair" ? <Pair /> : r.page !== "r" ? <Home /> : repos.error ? <Problem error={repos.error} retry={() => repos.refetch()} /> : !repos.data ? <Skeleton rows={10} /> : repo ? <Workspace repo={repo} view={r.view} /> : <Empty>This repository is not in the list any more. <button className="link" onClick={() => go("/")}>Show all repositories</button></Empty>}
        </Suspense></main>
        <AnimatePresence>{notes && repo && <Notebook key={repo.id} repo={repo} names={NAMES} close={() => setNotes(false)} />}</AnimatePresence>
      </div>
      {tour !== null && repo?.version ? <Tour repo={repo.id} end={() => { touring.set(null); setPref("toured", true); }} /> : null}
      {palette && <Palette repo={repo} notebook={() => setNotes(true)} where={(u) => describe(u, NAMES)} close={() => setPalette(false)} />}
      <Toasts />
    </div>
  );
}
