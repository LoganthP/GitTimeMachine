import { GitCommitHorizontal, GitMerge, Tag, Trash2, TriangleAlert } from "lucide-react";
import { animate } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useGet, type Commit, type Refs, type Repo } from "../api";
import { ago, bytes, date, num, plural, span } from "../format";
import { useCanvas } from "../parts/canvas";
import { Avatar, Empty, Problem, Section, Skeleton } from "../parts/ui";
import { drawRings, hitRings, rings, type Lives } from "../rings";
import { go, still, to } from "../store";
import type { HealthData } from "./Health";

interface Data {
  empty: boolean; commits: number; merges: number; contributor_count: number; files: number; deleted: number; first: number; latest: Commit; adds: number; dels: number; active_days: number; tags: number;
  days: [string, number][]; months: [string, number, number, number][]; deleted_months: [string, number][]; kinds: Record<string, number>;
  contributors: { name: string; email: string; commits: number; adds: number; dels: number; last: number }[]; ext: [string, number][]; hot: [string, number][]; growth: [number, number, number][];
  branches: { name: string; kind: string; head: boolean; oid: string; time: number; commits: number; ahead: number; behind: number; recent: number; active: boolean }[];
  events: { kind: string; time: number; text: string; who?: string; oid: string }[];
}
export function Count({ n }: { n: number }) {
  const ref = useRef<HTMLSpanElement>(null), was = useRef(0);
  useEffect(() => {
    if (still()) { if (ref.current) ref.current.textContent = num(n); was.current = n; return; }
    const a = animate(was.current, n, { duration: 0.7, ease: "easeOut", onUpdate: (v) => { if (ref.current) ref.current.textContent = num(Math.round(v)); } });
    was.current = n;
    return () => a.stop();
  }, [n]);
  return <span ref={ref}>{num(n)}</span>;
}
const monthEnd = (m: string) => { const [y, mo] = m.split("-").map(Number); return `${m}-${String(new Date(y, mo, 0).getDate()).padStart(2, "0")}`; };
/** Fills the gaps so that quiet months stay visible as gaps. */
export function everyMonth(m: [string, ...number[]][]): [string, ...number[]][] {
  if (!m.length) return [];
  const have = new Map(m.map((x) => [x[0], x])), out: [string, ...number[]][] = [];
  let [y, mo] = m[0][0].split("-").map(Number);
  const end = m[m.length - 1][0];
  for (let i = 0; i < 3000; i++) { const k = `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}`; out.push(have.get(k) ?? [k, ...m[0].slice(1).map(() => 0)] as [string, ...number[]]); if (k >= end) break; if (++mo > 12) { mo = 1; y++; } }
  return out;
}
const DAY = 864e5, utc = (d: string) => Date.parse(`${d}T00:00:00Z`), key = (t: number) => new Date(t).toISOString().slice(0, 10);

/** The project as growth rings at HEAD. Point at a file to name it, choose it to see its life. */
function Tree({ repo }: { repo: string }) {
  const l = useGet<Lives>(`/repos/${repo}/lives`, { staleTime: 60_000 }), R = useMemo(() => (l.data ? rings(l.data) : null), [l.data]);
  const [hover, setHover] = useState<string | null>(null);
  const G = (w: number, h: number) => ({ cx: w / 2, cy: h / 2 - 12, r: Math.min(w * 0.36, h / 2 - 48) });
  const { ref, size } = useCanvas((g, w, h, p) => { if (R) { const { cx, cy, r } = G(w, h); drawRings(g, R, R.n - 1, cx, cy, r, p, { labels: w > 420, hover }); } }, [R, hover]);
  const find = (e: React.MouseEvent) => { const b = e.currentTarget.getBoundingClientRect(), { cx, cy, r } = G(size.w, size.h); return R ? hitRings(R, R.n - 1, e.clientX - b.left - cx, e.clientY - b.top - cy, r) : null; };
  return <div className="well relative h-[clamp(300px,44vh,420px)] overflow-hidden rounded-2xl max-sm:h-[300px]">
    {l.error ? <Problem error={l.error} /> : !R && <Skeleton rows={9} h={22} />}
    <canvas ref={ref} role="img" aria-label="The files of this repository as growth rings. The oldest are in the centre, folders are directions, bright files changed recently." className={`absolute inset-0 h-full w-full ${hover ? "cursor-pointer" : ""}`} onMouseMove={(e) => setHover(find(e)?.path ?? null)} onMouseLeave={() => setHover(null)} onClick={(e) => { const s = find(e); if (s) go(to(repo, "lens", { path: s.path })); }} />
    <p className="pointer-events-none absolute inset-x-4 bottom-3 truncate text-dim">{hover ?? "Oldest files in the centre, folders as directions, bright where work is recent"}</p>
    <button className="btn absolute right-3 top-3" onClick={() => go(to(repo, "theater"))}>Watch it grow</button>
  </div>;
}

/** Commits per day over the project's own lifetime, so that short histories are not lost in an empty year. */
function Heartbeat({ days, repo }: { days: [string, number][]; repo: string }) {
  const map = useMemo(() => new Map(days), [days]), first = utc(days[0][0]), last = utc(days[days.length - 1][0]), whole = (last - first) / DAY + 1;
  const years = useMemo(() => [...new Set(days.map((d) => d[0].slice(0, 4)))].sort().reverse(), [days]);
  const long = whole > 371, [y, setY] = useState(years[0]);
  const a0 = long ? Math.max(first, utc(`${y}-01-01`)) : first, b0 = long ? Math.min(last, utc(`${y}-12-31`)) : last;
  const dow = (t: number) => (new Date(t).getUTCDay() + 6) % 7, a = a0 - dow(a0) * DAY, weeks = Math.max(1, Math.ceil(((b0 - a) / DAY + 1) / 7));
  const W = 1000, gap = weeks > 30 ? 3 : 5, cw = Math.min(weeks < 14 ? 72 : 40, (W - 34) / weeks - gap), ch = Math.min(cw, 20), H = 7 * (ch + gap) + 20;
  const shown = days.filter((d) => utc(d[0]) >= a0 && utc(d[0]) <= b0), max = Math.max(1, ...shown.map((d) => d[1])), total = shown.reduce((n, d) => n + d[1], 0);
  const openDay = (k: string) => go(to(repo, "commits", { since: k, until: k }));
  return <Section title="Heartbeat" note={`${plural(total, "commit")} on ${plural(shown.length, "day")}, ${date(a0 / 1000)} to ${date(b0 / 1000)}. Days are each author's own calendar days.`}
    side={long && <div className="flex flex-wrap gap-1">{years.slice(0, 10).map((x) => <button key={x} className="btn quiet" aria-pressed={x === y} onClick={() => setY(x)}>{x}</button>)}{years.length > 10 && <select className="field" aria-label="Earlier year" value={y} onChange={(e) => setY(e.target.value)}>{years.map((x) => <option key={x}>{x}</option>)}</select>}</div>}>
    <div className="overflow-x-auto pb-1"><svg viewBox={`0 0 ${weeks * (cw + gap) + 34} ${H}`} className="block text-dim" style={{ width: weeks * (cw + gap) + 34, minWidth: weeks > 30 ? 780 : undefined, maxWidth: "none" }} role="group" aria-label="Commits per day">
      {["Mon", "Wed", "Fri", "Sun"].map((d, i) => <text key={d} x={0} y={20 + i * 2 * (ch + gap) + ch * 0.72} fontSize={11} fill="currentColor">{d}</text>)}
      {Array.from({ length: weeks * 7 }, (_, i) => {
        const t = a + i * DAY, k = key(t), c = map.get(k) ?? 0, w = Math.floor(i / 7), out = t < a0 || t > b0, x = 34 + w * (cw + gap), yy = 20 + (i % 7) * (ch + gap), d = new Date(t);
        return <g key={k}>{(d.getUTCDate() === 1 || (i === 0 && (d.getUTCDate() < 22 || weeks < 9))) && <text x={x} y={11} fontSize={11} fill="currentColor">{d.toLocaleString("en", { month: "short", timeZone: "UTC" })}</text>}
          {!out && <rect x={x} y={yy} width={cw} height={ch} rx={3} fill={c ? "var(--cyan)" : "var(--raise)"} fillOpacity={c ? 0.3 + 0.7 * Math.sqrt(c / max) : 0.8} className={c ? "cursor-pointer hover:stroke-text" : ""} tabIndex={c ? 0 : undefined} role={c ? "button" : undefined} aria-label={c ? `${k}: ${plural(c, "commit")}` : undefined} onClick={c ? () => openDay(k) : undefined} onKeyDown={c ? (e) => { if (e.key === "Enter") openDay(k); } : undefined}><title>{`${k}: ${c ? plural(c, "commit") : "no commits"}`}</title></rect>}
          {!out && c > 0 && cw > 26 && <text x={x + cw / 2} y={yy + ch * 0.72} fontSize={11.5} fontWeight={600} textAnchor="middle" fill={c / max > 0.25 ? "var(--on-accent)" : "var(--text)"} className="pointer-events-none">{c}</text>}</g>;
      })}</svg></div></Section>;
}
function Growth({ g, repo }: { g: [number, number, number][]; repo: string }) {
  const [on, setOn] = useState<number | null>(null);
  const W = 640, H = 170, t0 = g[0][0], t1 = Math.max(t0 + 1, g[g.length - 1][0]), max = Math.max(1, ...g.map((p) => p[1]));
  // Commits made in one sitting share a date, so points are spaced by commit order rather than by time.
  const P = g.map((p, i) => [g.length > 1 ? (i / (g.length - 1)) * W : W, H - (p[1] / max) * (H - 16)]);
  const d = g.length === 1 ? `M0 ${P[0][1]}H${W}` : P.map((p, i) => (i ? `H${p[0]}V${p[1]}` : `M${p[0]} ${p[1]}`)).join(""), at = on ?? g.length - 1;
  return <Section title="Files over time" note={<>{plural(g[at][1], "file")}, {bytes(g[at][2])} on {date(g[at][0])}</>}>
    <svg viewBox={`0 0 ${W} ${H + 2}`} className="w-full" role="img" aria-label={`Number of files, from ${g[0][1]} to ${g[g.length - 1][1]}`} onMouseLeave={() => setOn(null)} onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setOn(Math.max(0, Math.min(g.length - 1, Math.round(((e.clientX - r.left) / r.width) * (g.length - 1))))); }} onClick={() => go(to(repo, "theater"))}>
      <defs><linearGradient id="gr" x1="0" x2="1"><stop offset="0" stopColor="var(--indigo)" /><stop offset="1" stopColor="var(--cyan)" /></linearGradient></defs>
      <path d={`${d}V${H}H0Z`} fill="url(#gr)" fillOpacity={0.14} /><path d={d} fill="none" stroke="url(#gr)" strokeWidth={2} /><circle cx={P[at][0]} cy={P[at][1]} r={4} fill="var(--cyan)" /></svg>
    <p className="flex justify-between text-[12px] text-dim"><span>{date(t0)}</span><span>Measured at {plural(g.length, "point")} along the main line of HEAD</span><span>{date(t1)}</span></p></Section>;
}
const EV: Record<string, [typeof Tag, string]> = { commit: [GitCommitHorizontal, "text-cyan"], merge: [GitMerge, "text-violet"], tag: [Tag, "text-amber"], deletion: [Trash2, "text-red"] };
const KIND: [string, string, string][] = [["M", "modified", "var(--cyan)"], ["A", "added", "var(--green)"], ["D", "deleted", "var(--red)"], ["R", "renamed", "var(--violet)"], ["C", "copied", "var(--indigo)"], ["T", "type changed", "var(--amber)"]];

export function Overview({ repo }: { repo: Repo }) {
  const id = repo.id;
  const o = useGet<Data>(`/repos/${id}/overview`), refs = useGet<Refs>(`/repos/${id}/refs`), h = useGet<HealthData>(`/repos/${id}/health`);
  if (o.error) return <Problem error={o.error} retry={() => o.refetch()} />;
  const d = o.data;
  if (!d) return <Skeleton rows={12} h={22} />;
  if (d.empty) return <Empty>This repository has no commits yet. Make one, then choose Refresh in the repository menu.</Empty>;
  const local = d.branches.filter((b) => b.kind === "branch"), shown = local.length ? local : d.branches, active = shown.filter((b) => b.active).length;
  const months = everyMonth(d.months), age = d.latest.time - d.first, kinds = KIND.filter((k) => d.kinds[k[0]]), changes = kinds.reduce((a, k) => a + d.kinds[k[0]], 0), topM = Math.max(1, ...months.map((m) => m[1]));
  const kpi = (n: number, label: string, sub: string, onClick: () => void, big?: boolean) => <button className="group min-w-0 text-left" onClick={onClick}><span className={`figure block transition-colors group-hover:text-cyan ${big ? "text-[60px] max-sm:text-[48px]" : "text-[30px]"}`}><Count n={n} /></span><span className="mt-1 block">{label}</span><span className="block text-[12.5px] text-dim">{sub}</span></button>;
  const short = d.days.length > 0 && utc(d.days[d.days.length - 1][0]) - utc(d.days[0][0]) < 70 * DAY;
  const bad = h.data?.checks.filter((c) => !c.ok) ?? [], people = d.contributors, topP = Math.max(1, ...people.map((p) => p.commits)), topH = Math.max(1, ...d.hot.map((x) => x[1]));
  return (
    <div className="page space-y-6">
      <div className="grid gap-x-8 gap-y-6 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
        <div className="flex flex-col justify-between gap-6">
          <header className="space-y-2"><h1 className="!text-[36px] !font-extralight [overflow-wrap:anywhere]">{repo.name}{repo.source === "sample" && <span className="ml-3 rounded border border-amber px-2 py-0.5 align-middle text-[13px] font-normal tracking-normal text-amber">Sample data</span>}</h1>
            <p className="max-w-[60ch] text-dim">{span(age)} of history, from {date(d.first)} to {date(d.latest.time)}. The latest commit is <button className="link" onClick={() => go(to(id, "commits", { sel: d.latest.oid }))}>{d.latest.summary}</button> by {d.latest.author}.</p></header>
          <div data-testid="kpis" className="grid grid-cols-[auto_1fr] items-end gap-x-10 gap-y-5 max-sm:grid-cols-1">
            {kpi(d.commits, "commits", `on ${plural(d.active_days, "day")}`, () => go(to(id, "commits")), true)}
            <div className="grid grid-cols-3 gap-x-6 gap-y-4 max-sm:grid-cols-2">
              {kpi(d.files, "files tracked", "at HEAD", () => go(to(id, "files", { at: "HEAD" })))}
              {kpi(active, active === 1 ? "active branch" : "active branches", `of ${shown.length} ${local.length ? "local" : "remote"}, last 90 days`, () => go(to(id, "branches")))}
              {kpi(d.merges, "merges", `${Math.round((d.merges / d.commits) * 100)}% of commits`, () => go(to(id, "commits", { type: "merge" })))}
              {kpi(d.contributor_count, "contributors", `${people[0].name} leads`, () => document.getElementById("people")?.scrollIntoView({ behavior: still() ? "auto" : "smooth" }))}
              {kpi(d.deleted, "deleted files", "can be investigated", () => go(to(id, "recovery", { tab: "deleted" })))}
              {kpi(h.data?.signals.length ?? 0, (h.data?.signals.length ?? 0) === 1 ? "signal" : "signals", "worth a look", () => go(to(id, "health")))}
            </div></div>
          {bad.length > 0 && <ul className="space-y-1">{bad.map((b) => <li key={b.label} className="flex items-start gap-2 text-amber"><TriangleAlert size={15} className="mt-0.5 shrink-0" />{b.note}</li>)}</ul>}
        </div>
        <Tree repo={id} />
      </div>
      {short ? <div className="grid gap-x-8 gap-y-6 lg:grid-cols-[auto_minmax(0,1fr)]"><Heartbeat days={d.days} repo={id} /><Growth g={d.growth} repo={id} /></div> : <Heartbeat days={d.days} repo={id} />}
      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-[1.25fr_1fr]">
        <Section title="Recent events"><ol className="relative ml-2 border-l border-line">{d.events.map((e, i) => { const [I, c] = EV[e.kind]; return <li key={i} className="relative pl-5"><span className={`absolute -left-[9px] top-2 grid size-[17px] place-items-center rounded-full bg-bg ${c}`}><I size={14} aria-label={e.kind} /></span><button className="flex w-full items-baseline gap-3 rounded py-1 text-left hover:text-cyan" onClick={() => go(e.kind === "deletion" ? to(id, "recovery", { tab: "deleted", path: e.text }) : to(id, "time", { ref: "*", at: e.oid }))}><span className="min-w-0 flex-1 truncate">{e.kind === "deletion" ? `${e.text} deleted` : e.kind === "tag" ? `Tagged ${e.text}` : e.text}</span><span className="shrink-0 text-dim">{date(e.time)}</span></button></li>; })}</ol></Section>
        <div className="space-y-6">{!short && <Growth g={d.growth} repo={id} />}
          <Section title="Kinds of change" note={`${plural(changes, "file change")} across all commits`}><div className="flex h-9 gap-0.5 overflow-hidden rounded-lg">{kinds.map((k) => <div key={k[0]} style={{ width: `${(d.kinds[k[0]] / changes) * 100}%`, background: k[2] }} title={`${d.kinds[k[0]]} ${k[1]}`} />)}</div><ul className="mt-2 flex flex-wrap gap-x-5">{kinds.map((k) => <li key={k[0]} className="flex items-center gap-2"><span className="size-2.5 rounded-sm" style={{ background: k[2] }} />{num(d.kinds[k[0]])} {k[1]}</li>)}</ul></Section></div>
        <div id="people"><Section title="Contributors" note={<>Counted by e-mail address. <button className="link" onClick={() => go(`/settings?repo=${id}#people`)}>Join identities</button></>}><ul>{people.slice(0, 8).map((c) => <li key={c.email + c.name}><button className="grid w-full grid-cols-[24px_minmax(0,9rem)_1fr_auto] items-center gap-3 rounded py-1.5 text-left hover:text-cyan" title={`${c.email}, last commit ${date(c.last)}`} onClick={() => go(to(id, "commits", { person: c.email }))}><Avatar name={c.name} size={24} /><span className="truncate">{c.name}</span><span className="h-1.5 rounded bg-gradient-to-r from-indigo to-cyan" style={{ width: `${(c.commits / topP) * 100}%` }} /><span className="tabular-nums">{num(c.commits)}<span className="sr-only"> commits</span></span></button></li>)}</ul></Section></div>
        <Section title="Branches" note={`Compared with ${refs.data?.head_branch ?? "HEAD"}`} side={<button className="link" onClick={() => go(to(id, "branches"))}>Open the observatory</button>}><table className="w-full text-left"><thead className="text-dim"><tr className="[&_th]:pb-1 [&_th]:font-normal"><th>Branch</th><th className="text-right">Ahead</th><th className="text-right">Behind</th><th className="text-right">Last commit</th></tr></thead><tbody>{shown.slice(0, 8).map((b) => <tr key={b.kind + b.name} className="border-t border-edge"><td className="max-w-40 truncate py-1.5"><button className="link" onClick={() => go(to(id, "graph", { sel: b.oid, mode: "branch" }))}>{b.name}</button></td><td className="text-right tabular-nums">{b.ahead}</td><td className="text-right tabular-nums">{b.behind}</td><td className="text-right text-dim">{date(b.time)}</td></tr>)}</tbody></table>{shown.length > 8 && <p className="mt-2 text-dim">{shown.length - 8} more in the observatory.</p>}</Section>
        <Section title="Most changed files" side={<button className="link" onClick={() => go(to(id, "analytics"))}>See the evolution</button>}><ul>{d.hot.slice(0, 8).map(([p, n]) => <li key={p}><button className="relative flex w-full items-center gap-3 rounded px-2 py-1.5 text-left hover:text-cyan" onClick={() => go(to(id, "lens", { path: p }))}><span className="absolute inset-y-1 left-0 rounded bg-indigo/20" style={{ width: `${(n / topH) * 100}%` }} /><span className="hash relative min-w-0 flex-1 truncate">{p}</span><span className="relative tabular-nums">{num(n)}<span className="sr-only"> changes</span></span></button></li>)}</ul></Section>
        <Section title="Commits by month"><div className="flex h-32 items-end gap-px" role="list">{months.map((m) => <button role="listitem" key={m[0]} disabled={!m[1]} title={`${m[0]}: ${plural(m[1], "commit")}`} aria-label={`${m[0]}: ${plural(m[1], "commit")}`} onClick={() => go(to(id, "commits", { since: `${m[0]}-01`, until: monthEnd(m[0]) }))} className="group flex h-full min-w-0 max-w-14 flex-1 items-end !opacity-100"><span className="w-full rounded-t-sm bg-gradient-to-t from-indigo/70 to-cyan group-hover:brightness-125" style={{ height: `${m[1] ? Math.max(3, (m[1] / topM) * 100) : 0}%` }} /></button>)}</div><p className="mt-1 flex justify-between border-t border-line pt-1 text-[12px] text-dim" style={{ maxWidth: months.length * 57 }}><span>{months[0]?.[0]}</span><span>{months.length > 1 && months[months.length - 1]?.[0]}</span></p></Section>
      </div>
      <p className="text-dim">Read {repo.indexed_at ? ago(repo.indexed_at) : "never"} from {repo.location}.</p>
    </div>
  );
}
