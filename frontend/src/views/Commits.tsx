import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useState } from "react";
import { qs, useGet, type Commit, type CommitFull, type FileDiff, type Refs, type Repo } from "../api";
import { date, num, plural, short } from "../format";
import { CommitDetail } from "../parts/CommitDetail";
import { Diff } from "../parts/Diff";
import { Avatar, Delta, Empty, Problem, Skeleton, useDebounced } from "../parts/ui";
import { go, to, useKeys, useRoute } from "../store";

export const TYPES: [string, string][] = [["", "Any type"], ["regular", "Ordinary commits"], ["merge", "Merges"], ["root", "First commits"], ["feat", "feat:"], ["fix", "fix:"], ["docs", "docs:"], ["refactor", "refactor:"], ["test", "test:"], ["chore", "chore:"], ["perf", "perf:"], ["style", "style:"]];
export const dayRange = (a?: string, b?: string) => ({ from: a ? new Date(`${a}T00:00:00`).getTime() / 1000 || undefined : undefined, to: b ? new Date(`${b}T23:59:59`).getTime() / 1000 || undefined : undefined });
const SIZE = 100;
const KEYS = ["q", "author", "hash", "ref", "type", "path", "since", "until", "person"] as const;

export function Commits({ repo: { id: repo } }: { repo: Repo }) {
  const { q } = useRoute();
  const refs = useGet<Refs>(`/repos/${repo}/refs`);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const val = (k: string) => draft[k] ?? q[k] ?? "";
  const settled = useDebounced(draft);
  const put = (p: Record<string, string | null | undefined>, replace = true) => go(to(repo, "commits", { ...q, ...p }), replace);
  useEffect(() => { if (Object.keys(settled).length) { put({ ...settled, page: null }); setDraft({}); } }, [settled]); // eslint-disable-line
  const page = Math.max(0, +(q.page ?? 0) || 0);
  const badHash = !!q.hash && !/^[0-9a-f]{1,40}$/i.test(q.hash);
  const list = useGet<{ total: number; commits: Commit[] }>(badHash ? null : `/repos/${repo}/commits${qs({ q: q.q, author: q.author, hash: q.hash, ref: q.ref, type: q.type, path: q.path, person: q.person, ...dayRange(q.since, q.until), offset: page * SIZE, limit: SIZE })}`, { placeholderData: (p) => p });
  const [parent, setParent] = useState(0);
  useEffect(() => setParent(0), [q.sel]);
  const detail = useGet<CommitFull>(q.sel ? `/repos/${repo}/commits/${encodeURIComponent(q.sel)}${qs({ parent: parent || undefined })}` : null);
  const c = detail.data;
  const f = c?.diff.changes.find((x) => x.path === q.file);
  const fd = useGet<FileDiff>(c && f ? `/repos/${repo}/compare/file${qs({ from: c.diff.parent ?? c.oid, to: c.oid, old: f.status === "A" || !c.diff.parent ? undefined : f.old_path ?? f.path, new: f.status === "D" ? undefined : f.path })}` : null);
  const rows = list.data?.commits ?? [], total = list.data?.total ?? 0;
  const at = rows.findIndex((r) => r.oid === q.sel);
  const step = (n: number) => { const r = rows[at + n]; if (r) { put({ sel: r.oid, file: null }); document.querySelector(`[data-oid="${r.oid}"]`)?.scrollIntoView({ block: "nearest" }); } };
  useKeys({ ArrowDown: () => step(1), ArrowUp: () => step(-1), Escape: () => put(f ? { file: null } : { sel: null }) });
  const active = KEYS.some((k) => val(k));
  const input = (k: string, label: string, w = "w-40") => <input className={`field ${w}`} aria-label={label} placeholder={label} value={val(k)} onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))} />;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
        {input("q", "Message", "w-44")}{input("author", "Author", "w-32")}{input("hash", "Hash", "w-28 hash")}{input("path", "Changed file", "w-36")}
        <select className="field w-32" aria-label="Branch" value={q.ref ?? ""} onChange={(e) => put({ ref: e.target.value, page: null })}><option value="">All branches</option>{refs.data?.refs.map((r) => <option key={r.kind + r.name}>{r.name}</option>)}</select>
        <select className="field w-32" aria-label="Commit type" value={q.type ?? ""} onChange={(e) => put({ type: e.target.value, page: null })}>{TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <label className="flex items-center gap-2 text-dim">From<input type="date" className="field" value={q.since ?? ""} onChange={(e) => put({ since: e.target.value, page: null })} /></label>
        <label className="flex items-center gap-2 text-dim">to<input type="date" className="field" value={q.until ?? ""} onChange={(e) => put({ until: e.target.value, page: null })} /></label>
        {active && <button className="btn quiet" onClick={() => { setDraft({}); go(to(repo, "commits", { sel: q.sel })); }}><X size={14} />Clear filters</button>}
        {q.person && <span className="rounded border border-line px-2 py-1">Person: {q.person}</span>}
      </div>
      <div className="flex min-h-0 flex-1">
        <section className={`flex min-w-0 flex-col border-r border-line ${q.sel ? "w-[380px] shrink-0 max-lg:hidden" : "flex-1"}`} aria-label="Commits">
          <div className="min-h-0 flex-1 overflow-auto" data-testid="commit-list">
            {badHash ? <Empty>A commit hash contains only the characters 0–9 and a–f.</Empty> : list.error ? <Problem error={list.error} retry={() => list.refetch()} /> : !list.data ? <Skeleton rows={12} /> : !rows.length ? <Empty>No commit matches these filters. Remove one to widen the search.</Empty>
              : rows.map((r) => (
                <button key={r.oid} data-oid={r.oid} className="row-btn border-b border-b-line/50" aria-current={r.oid === q.sel} onClick={() => put({ sel: r.oid, file: null }, false)}>
                  <span className="flex items-baseline gap-3"><span className="min-w-0 flex-1 truncate">{r.summary || "(no message)"}</span>{!q.sel && <><span className="w-40 truncate text-dim max-md:hidden"><Avatar name={r.author} />{r.author}</span><span className="w-28 text-right max-sm:hidden"><Delta a={r.adds} d={r.dels} /></span><span className="w-20 text-right text-dim max-md:hidden">{plural(r.files, "file")}</span><span className="w-24 text-right text-dim">{date(r.time)}</span></>}<span className="hash text-cyan max-sm:hidden">{short(r.oid)}</span></span>
                  {q.sel && <span className="flex gap-3 text-[12.5px] text-dim"><span className="truncate">{r.author}</span><span className="ml-auto shrink-0">{date(r.time)}</span></span>}
                </button>
              ))}
          </div>
          <div className="flex items-center gap-2 border-t border-line px-4 py-1.5"><span className="mr-auto text-dim">{total ? `${num(page * SIZE + 1)} to ${num(Math.min(total, (page + 1) * SIZE))} of ${plural(total, "commit")}` : ""}</span>
            <button className="btn quiet icon" aria-label="Newer commits" disabled={!page} onClick={() => put({ page: String(page - 1) })}><ChevronLeft size={16} /></button><button className="btn quiet icon" aria-label="Older commits" disabled={(page + 1) * SIZE >= total} onClick={() => put({ page: String(page + 1) })}><ChevronRight size={16} /></button></div>
        </section>
        {q.sel && <section className={`overflow-auto bg-panel ${f ? "w-[400px] shrink-0 border-r border-line max-xl:hidden" : "min-w-0 flex-1"}`} aria-label="Commit details">
          <div className="sticky top-0 z-10 float-right p-2"><button className="btn quiet" onClick={() => put({ sel: null, file: null })}><X size={15} />Close</button></div>
          {detail.error ? <Problem error={detail.error} retry={() => detail.refetch()} /> : c ? <CommitDetail c={c} repo={repo} current={q.file} pick={(x) => put({ file: x.path }, false)} parent={parent} setParent={setParent} /> : <Skeleton rows={9} />}
        </section>}
        {f && c && <section className="flex min-w-0 flex-1 flex-col" aria-label="Changes in file">
          <div className="flex items-center gap-2 border-b border-line px-3 py-1.5"><span className="hash min-w-0 flex-1 truncate" title={f.path}>{f.path}</span>{f.status !== "D" && <button className="btn quiet" onClick={() => go(to(repo, "files", { at: c.oid, path: f.path }))}>Open file</button>}<button className="btn quiet icon" aria-label="Close file" onClick={() => put({ file: null })}><X size={16} /></button></div>
          <div className="min-h-0 flex-1">{fd.error ? <Problem error={fd.error} /> : fd.data ? <Diff d={fd.data} repo={repo} from={c.diff.parent} to={c.oid} /> : <Skeleton />}</div>
        </section>}
      </div>
    </div>
  );
}
