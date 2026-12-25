import { ArrowLeftRight, ChevronDown, ChevronUp } from "lucide-react";
import { useEffect } from "react";
import { qs, useGet, type Change, type CommitFull, type Comparison, type FileDiff, type Refs, type Repo, type Side } from "../api";
import { plural, short, when } from "../format";
import { ChangeList } from "../parts/CommitDetail";
import { Diff } from "../parts/Diff";
import { Delta, Download, Empty, Problem, RevPicker, Skeleton } from "../parts/ui";
import { go, to, useKeys, useRoute } from "../store";

const label = (s?: Side) => (!s ? "" : s.kind === "worktree" ? "Files as they are on disk" : `${s.summary}, ${when(s.time!)}`);
export function Compare({ repo: { id: repo } }: { repo: Repo }) {
  const { q } = useRoute();
  const refs = useGet<Refs>(`/repos/${repo}/refs`);
  const put = (p: Record<string, string | null | undefined>, replace = false) => go(to(repo, "compare", { ...q, ...p }), replace);
  // Without a choice, start with the newest commit against its parent.
  const head = useGet<CommitFull>(!q.from && !q.to && refs.data?.head ? `/repos/${repo}/commits/${refs.data.head}` : null);
  useEffect(() => { if (head.data && !q.from && !q.to) put({ from: head.data.diff.parent ?? head.data.oid, to: head.data.oid }, true); }, [head.data]); // eslint-disable-line
  const pair = !!q.from && !!q.to, single = !!(q.old || q.new);
  const cmp = useGet<Comparison>(pair ? `/repos/${repo}/compare${qs({ from: q.from, to: q.to })}` : null);
  const list = cmp.data?.changes ?? [];
  const f: Change | undefined = single ? undefined : list.find((c) => c.path === q.file) ?? list[0];
  const fd = useGet<FileDiff>(!pair ? null : single ? `/repos/${repo}/compare/file${qs({ from: q.from, to: q.to, old: q.old, new: q.new })}` : f ? `/repos/${repo}/compare/file${qs({ from: q.from, to: q.to, old: f.status === "A" ? undefined : f.old_path ?? f.path, new: f.status === "D" ? undefined : f.path })}` : null);
  const i = f ? list.indexOf(f) : -1;
  const step = (n: number) => { const c = list[i + n]; if (c) put({ file: c.path }, true); };
  useKeys({ "]": () => step(1), "[": () => step(-1) });
  const wt = (q.from === "WORKTREE") !== (q.to === "WORKTREE");
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
        <RevPicker repo={repo} label="From" worktree value={q.from ?? ""} set={(v) => put({ from: v, file: null })} />
        <button className="btn quiet icon" aria-label="Swap sides" title="Swap sides" onClick={() => put({ from: q.to, to: q.from, old: q.new, new: q.old })}><ArrowLeftRight size={16} /></button>
        <RevPicker repo={repo} label="To" worktree value={q.to ?? ""} set={(v) => put({ to: v, file: null })} />
        {!refs.data?.bare && !wt && <button className="btn quiet" onClick={() => put({ from: "HEAD", to: "WORKTREE", old: null, new: null, file: null })}>Uncommitted changes</button>}
        {pair && cmp.data && <span className="ml-auto flex flex-wrap items-center gap-2"><Download href={`/api/repos/${repo}/export/diff.patch${qs({ a: q.from, b: q.to })}`}>Patch</Download><Download href={`/api/repos/${repo}/export/diff.md${qs({ a: q.from, b: q.to })}`}>Report</Download></span>}
      </div>
      {cmp.data && <p className="flex flex-wrap items-center gap-x-6 border-b border-line px-4 py-2 text-dim"><span className="min-w-0 truncate">{label(cmp.data.from)}</span><span aria-hidden>→</span><span className="min-w-0 truncate">{label(cmp.data.to)}</span></p>}
      {cmp.error ? <Problem error={cmp.error} retry={() => cmp.refetch()} /> : !pair ? <Empty>Choose two versions. Each side can be a commit, a branch, a tag or the working files.</Empty> : !cmp.data ? <Skeleton rows={10} /> : (
        <div className="flex min-h-0 flex-1 max-md:flex-col">
          {!single && <aside className="flex w-[340px] shrink-0 flex-col border-r border-line bg-panel max-md:h-52 max-md:w-full" aria-label="Changed files">
            <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-1.5"><span>{plural(cmp.data.files, "changed file")}</span><Delta a={cmp.data.adds} d={cmp.data.dels} />
              <span><button className="btn quiet icon" aria-label="Previous file" title="Previous file ([)" disabled={i <= 0} onClick={() => step(-1)}><ChevronUp size={16} /></button><button className="btn quiet icon" aria-label="Next file" title="Next file (])" disabled={i < 0 || i >= list.length - 1} onClick={() => step(1)}><ChevronDown size={16} /></button></span></div>
            <div className="min-h-0 flex-1 overflow-auto"><ChangeList key={`${q.from}${q.to}`} changes={list} total={cmp.data.files} current={f?.path} pick={(c) => put({ file: c.path })} /></div>
          </aside>}
          <section className="flex min-w-0 flex-1 flex-col" aria-label="Comparison of file">
            {single && <div className="flex flex-wrap items-center gap-3 border-b border-line px-3 py-1.5"><span className="hash truncate">{q.old ?? "nothing"} at {short(q.from!)} → {q.new ?? "nothing"} at {short(q.to!)}</span><button className="btn quiet ml-auto" onClick={() => put({ old: null, new: null })}>Compare all files</button></div>}
            {!single && f && <p className="hash truncate border-b border-line px-3 py-1.5">{f.old_path && `${f.old_path} → `}{f.path}</p>}
            <div className="min-h-0 flex-1">{fd.error ? <Problem error={fd.error} /> : fd.data ? <Diff d={fd.data} repo={repo} from={q.from} to={q.to} /> : !single && !list.length ? <Empty>These two versions have identical files.</Empty> : <Skeleton />}</div>
          </section>
        </div>
      )}
    </div>
  );
}
