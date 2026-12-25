import { useMemo } from "react";
import { useGet, type Change, type Commit, type CommitFull, type Dep, type Repo, type Together } from "../api";
import { date, plural, short } from "../format";
import { Avatar, Delta, PathName, Problem, RevPicker, Section, Skeleton, Status } from "../parts/ui";
import { RefTag } from "../parts/CommitDetail";
import { go, still, to, useRoute } from "../store";
import { DepList, TogetherList } from "./Lens";

interface Data { commit: CommitFull; parent: string | null; changes: Change[]; total: number; dirs: [string, number, number, number][]; users: Dep[]; users_total: number; uses: Dep[]; uses_total: number; further: string[]; together: Together[]; before: Commit[]; after: Commit[]; contained: string[]; missing: string[]; scan: { scanned: number; skipped: number } }
const dir = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf("/")));

/** Changed folders in the middle, folders that import them on the right, one more step beyond. */
function Reach({ d }: { d: Data }) {
  const out = useMemo(() => {
    const g = new Map<string, { dir: string; n: number; from: Set<string> }>();
    for (const u of d.users.filter((u) => !u.changed)) { const k = dir(u.from), e = g.get(k) ?? { dir: k, n: 0, from: new Set() }; e.n++; e.from.add(dir(u.to)); g.set(k, e); }
    return [...g.values()].sort((a, b) => b.n - a.n).slice(0, 9);
  }, [d]);
  const linked = new Set(out.flatMap((o) => [...o.from])), mid = d.dirs.slice().sort((a, b) => +linked.has(b[0]) - +linked.has(a[0]) || b[2] + b[3] - a[2] - a[3]).slice(0, 9), far = [...new Set(d.further.map(dir))].slice(0, 9), rows = Math.max(mid.length, out.length, far.length, 1), H = rows * 46 + 34, y = (i: number, n: number) => 46 + ((rows - n) * 46) / 2 + i * 46, at = new Map(mid.map((m, i) => [m[0], y(i, mid.length)]));
  const box = (x: number, yy: number, w: number, text: string, sub: string, c: string, dash?: boolean) => <g key={x + text}><rect x={x} y={yy - 17} width={w} height={36} rx={9} fill="var(--panel)" stroke={c} strokeDasharray={dash ? "4 3" : undefined} /><text x={x + 12} y={yy - 1} fontSize={12.5} fill="var(--text)">{text.length > 30 ? `…${text.slice(-29)}` : text}</text><text x={x + 12} y={yy + 13} fontSize={11} fill="var(--dim)">{sub}</text></g>;
  return <div className="well overflow-x-auto rounded-2xl p-4"><svg viewBox={`0 0 1060 ${H}`} className="min-w-[820px]" role="img" aria-label={`${mid.length} changed folders, ${out.length} folders that import them, ${far.length} folders one step further`} data-testid="reach">
    <text x={20} y={16} fontSize={12.5} fill="var(--dim)">Changed by this commit</text><text x={410} y={16} fontSize={12.5} fill="var(--dim)">Import a changed file</text><text x={800} y={16} fontSize={12.5} fill="var(--dim)">Import one of those</text>
    {out.flatMap((o, i) => [...o.from].filter((f) => at.has(f)).map((f) => { const a = at.get(f)!, b = y(i, out.length); return <path key={f + o.dir} className={still() ? "" : "trace"} pathLength={1} d={`M270 ${a}C340 ${a} 340 ${b} 410 ${b}`} fill="none" stroke="var(--cyan)" strokeWidth={1.6} opacity={0.75} />; }))}
    {far.length > 0 && out.length > 0 && far.map((f, i) => <path key={f} d={`M660 ${y(Math.min(i, out.length - 1), out.length)}C730 ${y(Math.min(i, out.length - 1), out.length)} 730 ${y(i, far.length)} 800 ${y(i, far.length)}`} fill="none" stroke="var(--line)" strokeWidth={1.4} />)}
    {mid.map((m, i) => box(20, y(i, mid.length), 250, m[0] || "top folder", `${plural(m[1], "file")}, +${m[2]} −${m[3]}`, "var(--cyan)"))}{out.map((o, i) => box(410, y(i, out.length), 250, o.dir || "top folder", plural(o.n, "import"), "var(--indigo)"))}{far.map((f, i) => box(800, y(i, far.length), 240, f || "top folder", "possible reach only", "var(--line)", true))}
    {!out.length && <text x={410} y={y(0, 1) + 5} fontSize={13} fill="var(--dim)">No unchanged file imports them</text>}</svg></div>;
}
export function Impact({ repo: { id } }: { repo: Repo }) {
  const { q } = useRoute(), at = q.at ?? "HEAD", d = useGet<Data>(`/repos/${id}/impact?commit=${encodeURIComponent(at)}`), D = d.data;
  const near = (l: Commit[], none: string) => l.length ? l.map((c) => <button key={c.oid} className="flex w-full items-baseline gap-3 border-t border-edge py-1.5 text-left hover:text-cyan" onClick={() => go(to(id, "impact", { at: c.oid }))}><span className="min-w-0 flex-1 truncate">{c.summary}</span><span className="shrink-0 text-dim">{date(c.time)}</span></button>) : <p className="text-dim">{none}</p>;
  return (
    <div className="page space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4"><h1>What a commit touches</h1><RevPicker repo={id} label="Commit" value={at} set={(v) => go(to(id, "impact", { at: v }))} /></header>
      {d.error ? <Problem error={d.error} retry={() => d.refetch()} /> : !D ? <Skeleton rows={12} /> : <>
        <div className="space-y-3"><p className="text-[22px] font-light [overflow-wrap:anywhere]">{D.commit.summary}</p><p className="flex flex-wrap items-center gap-x-5 text-dim"><span className="flex items-center"><Avatar name={D.commit.author} />{D.commit.author}</span><span>{date(D.commit.time)}</span><button className="link hash" onClick={() => go(to(id, "commits", { sel: D.commit.oid }))}>{short(D.commit.oid)}</button><span>{plural(D.total, "file")} in {plural(D.dirs.length, "folder")}</span><Delta a={D.changes.reduce((n, c) => n + c.adds, 0)} d={D.changes.reduce((n, c) => n + c.dels, 0)} />{D.commit.merge && <span>Compared with its first parent</span>}</p></div>
        <Reach d={D} />
        <p className="max-w-[86ch] text-dim">Solid boxes rest on import statements that exist at this commit. They show which files refer to the changed ones. Whether the change alters how those files behave is something only tests or a reader can say. {D.scan.scanned} source files were read{D.scan.skipped > 0 && `, ${D.scan.skipped} were skipped because of size or location`}.</p>
        <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
          <Section title="Files that import what changed" note={`${plural(D.users_total, "import statement")}, confirmed in the code${D.users.some((u) => u.before) ? ". Some refer to files that this commit deleted" : ""}`}>{D.users.length ? <DepList repo={id} at={D.commit.oid} list={D.users} side="from" /> : <p className="text-dim">None found. The changed files may be entry points, documents or in a language that is not read.</p>}</Section>
          <Section title="Often changed with these files" note="Inferred from past commits. Worth a look, not a dependency"><TogetherList repo={id} list={D.together} /></Section>
          <Section title="Changed files"><div className="max-h-96 overflow-auto">{D.changes.slice(0, 300).map((c) => <button key={c.path + c.status} className="row-btn flex items-center gap-2 !pl-1" onClick={() => go(to(id, "commits", { sel: D.commit.oid, file: c.path }))}><Status s={c.status} /><PathName path={c.path} old={c.old_path} /><span className="ml-auto"><Delta a={c.adds} d={c.dels} binary={c.binary} /></span></button>)}{D.total > 300 && <p className="text-dim">The first 300 of {D.total}.</p>}</div></Section>
          <div className="space-y-6"><Section title="Earlier work on the same files">{near(D.before, "These files had no earlier commits.")}</Section><Section title="Later work on the same files">{near(D.after, "Nobody has touched these files since.")}</Section></div>
          <Section title="Branches" className="lg:col-span-2"><div className="grid gap-6 sm:grid-cols-2"><div><h3 className="mb-2">Contain this commit</h3><p className="flex flex-wrap gap-1.5">{D.contained.length ? D.contained.map((n) => <RefTag key={n} r={{ name: n, kind: "branch" }} onClick={() => go(to(id, "branches", { b: n }))} />) : <span className="text-dim">None. Only a tag or a detached HEAD leads here.</span>}</p></div><div><h3 className="mb-2">Do not contain it</h3><p className="flex flex-wrap gap-1.5">{D.missing.length ? D.missing.map((n) => <RefTag key={n} r={{ name: n, kind: "remote" }} onClick={() => go(to(id, "branches", { b: n }))} />) : <span className="text-dim">Every branch has it.</span>}</p></div></div></Section>
        </div></>}
    </div>
  );
}
