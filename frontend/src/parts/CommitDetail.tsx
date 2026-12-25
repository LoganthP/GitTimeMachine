import { Box, GitCompareArrows, Network, FolderTree, History, Milestone, Radar } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import type { Change, CommitFull, RefName } from "../api";
import { plural, reflow, when } from "../format";
import { go, still, to } from "../store";
import { Delta, Hash, PathName, Status } from "./ui";

export const RefTag = ({ r, onClick }: { r: RefName; onClick?: () => void }) => {
  const c = r.kind === "tag" ? "border-amber text-amber rounded-l-none border-l-4" : r.kind === "remote" ? "border-dim text-dim border-dashed" : "border-indigo text-indigo";
  const cl = `inline-block max-w-52 truncate rounded border px-1.5 text-[12px] ${c}`;
  return onClick ? <button className={cl} onClick={onClick} title={`${r.kind === "tag" ? "Tag" : "Branch"} ${r.name}`}>{r.name}</button> : <span className={cl} title={r.name}>{r.name}</span>;
};

export function ChangeList({ changes, total, current, pick }: { changes: Change[]; total: number; current?: string; pick: (c: Change) => void }) {
  const [n, setN] = useState(60);
  return (
    <div>
      {changes.slice(0, n).map((c, i) => (
        <motion.div key={c.path + c.status} initial={still() || i > 14 ? false : { opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.2, delay: Math.min(i, 14) * 0.02 }}>
          <button className="row-btn flex items-center gap-2" aria-current={current === c.path} onClick={() => pick(c)}><Status s={c.status} /><PathName path={c.path} old={c.old_path} /><span className="ml-auto"><Delta a={c.adds} d={c.dels} binary={c.binary} /></span></button>
        </motion.div>
      ))}
      {changes.length > n && <button className="btn m-3" onClick={() => setN(n + 200)}>Show more files</button>}
      {total > changes.length && n >= changes.length && <p className="px-3 py-2 text-dim">Only the first {plural(changes.length, "file")} of {total} are listed. Export the patch to see all of them.</p>}
    </div>
  );
}

export function CommitDetail({ c, repo, current, pick, parent, setParent, compact }: { c: CommitFull; repo: string; current?: string; pick: (c: Change) => void; parent?: number; setParent?: (n: number) => void; compact?: boolean }) {
  const body = c.message.split("\n").slice(1).join("\n").trim();
  const open = (oid: string) => go(to(repo, compact ? "time" : "commits", compact ? { at: oid } : { sel: oid }));
  const sameWho = c.author === c.committer && c.email === c.committer_email;
  return (
    <div>
      <div className="space-y-3 p-4">
        {!compact && <h2 className="text-[17px]">{c.summary || "(no message)"}</h2>}
        {body && <p className="whitespace-pre-wrap text-dim [overflow-wrap:anywhere]">{reflow(body)}</p>}
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 [&_dt]:text-dim">
          <dt>Author</dt><dd className="[overflow-wrap:anywhere]"><button className="link" title="Show commits by this author" onClick={() => go(to(repo, "commits", { author: c.email || c.author }))}>{c.author}</button> <span className="text-dim">{c.email}</span></dd>
          <dt>Written</dt><dd>{when(c.time, c.date)}</dd>
          {(!sameWho || c.commit_time !== c.time) && <><dt>Committed</dt><dd>{sameWho ? "" : `${c.committer}, `}{when(c.commit_time, c.commit_date)}</dd></>}
          <dt>Commit</dt><dd className="hash [overflow-wrap:anywhere]">{compact ? <Hash oid={c.oid} /> : c.oid}</dd>
          <dt>{c.parents.length === 1 ? "Parent" : "Parents"}</dt><dd className="flex flex-wrap gap-x-3">{c.parents.length ? c.parents.map((p) => <Hash key={p} oid={p} onClick={() => open(p)} />) : "None, this is where a history begins"}</dd>
          {c.children.length > 0 && <><dt>{c.children.length === 1 ? "Child" : "Children"}</dt><dd className="flex flex-wrap gap-x-3">{c.children.slice(0, 12).map((p) => <Hash key={p} oid={p} onClick={() => open(p)} />)}</dd></>}
          {c.refs.length > 0 && <><dt>Points here</dt><dd className="flex flex-wrap gap-1.5">{c.refs.map((r) => <RefTag key={r.kind + r.name} r={r} />)}</dd></>}
          <dt>On branches</dt><dd className="flex flex-wrap gap-1.5">{c.branches.length ? c.branches.slice(0, 10).map((r) => <RefTag key={r.name} r={r} onClick={() => go(to(repo, "commits", { ref: r.name }))} />) : <span className="text-dim">No current branch, only a tag or detached HEAD</span>}{c.branches.length > 10 && <span className="text-dim">and {c.branches.length - 10} more</span>}</dd>
        </dl>
        {c.boundary && <p className="text-amber">This clone is shallow. The parent commit is not available, so every file appears as added.</p>}
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={() => go(to(repo, "impact", { at: c.oid }))}><Radar size={15} />Impact</button>
          <button className="btn" onClick={() => go(to(repo, "capsules", { at: c.oid }))}><Milestone size={15} />Make a capsule</button>
          {!compact && <button className="btn" onClick={() => go(to(repo, "time", { at: c.oid }))}><History size={15} />Travel here</button>}
          <button className="btn" onClick={() => go(to(repo, "graph", { sel: c.oid }))}><Network size={15} />Show in graph</button><button className="btn" onClick={() => go(to(repo, "observatory", { sel: c.oid }))}><Box size={15} />Show in 3D</button>
          <button className="btn" onClick={() => go(to(repo, "files", { at: c.oid }))}><FolderTree size={15} />Browse files</button>
          {c.diff.parent && <button className="btn" onClick={() => go(to(repo, "compare", { from: c.diff.parent!, to: c.oid }))}><GitCompareArrows size={15} />Compare</button>}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-y border-line px-4 py-2">
        <span>{plural(c.diff.files, "changed file")}</span><Delta a={c.diff.adds} d={c.diff.dels} />
        {c.parents.length > 1 && setParent && <label className="flex w-full items-center gap-2 text-dim">Compared with parent
          <select aria-label="Compared with parent" className="field" value={parent ?? 0} onChange={(e) => setParent(+e.target.value)}>{c.parents.map((p, i) => <option key={p} value={i}>{i + 1}: {p.slice(0, 8)}</option>)}</select></label>}
      </div>
      <ChangeList key={c.oid + (parent ?? 0)} changes={c.diff.changes} total={c.diff.files} current={current} pick={pick} />
      {c.diff.files === 0 && <p className="p-4 text-dim">{c.merge ? "This merge brought in no difference compared with this parent." : "This commit changed no files."}</p>}
    </div>
  );
}
