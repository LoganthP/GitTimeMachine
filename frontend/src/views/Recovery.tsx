import { useQueryClient } from "@tanstack/react-query";
import { Check, CircleAlert, FileWarning, ShieldCheck, Trash2 } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { ApiError, post, qs, rawUrl, useGet, type Config, type Deleted, type FileView, type Repo } from "../api";
import { bytes, date, plural, short, when } from "../format";
import { Delta, Download, Empty, Hash, Modal, PathName, Problem, RevPicker, Skeleton, Spinner, Tabs, useDebounced } from "../parts/ui";
import { addPick, basket, dropPick, go, still, to, useBasket, useRoute, type Pick } from "../store";
import { Preview, VersionList } from "./Files";

type Tab = "deleted" | "recover" | "log";
export function Recovery({ repo }: { repo: Repo }) {
  const { q } = useRoute();
  const tab = (q.tab ?? "deleted") as Tab;
  const n = useBasket(repo.id).length;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b border-line px-4"><Tabs label="Recovery" value={tab} set={(t) => go(to(repo.id, "recovery", { tab: t }))} items={[["deleted", "Deleted files"], ["recover", n ? `Recover (${n})` : "Recover"], ["log", "Recovery log"]]} /></div>
      <div className="min-h-0 flex-1">{tab === "deleted" ? <Detective repo={repo.id} /> : tab === "recover" ? <Recover repo={repo} /> : <Log repo={repo.id} />}</div>
    </div>
  );
}

// ---------- deleted files ----------
function Detective({ repo }: { repo: string }) {
  const { q } = useRoute();
  const [text, setText] = useState(q.q ?? "");
  const [scope, setScope] = useState("all"), [page, setPage] = useState(0);
  const needle = useDebounced(text);
  useEffect(() => setPage(0), [needle, scope]);
  const d = useGet<{ total: number; shallow: boolean; files: Deleted[] }>(`/repos/${repo}/deleted${qs({ q: needle, scope, offset: page * 100 })}`, { placeholderData: (p) => p });
  const linked = useGet<{ files: Deleted[] }>(q.path && d.data && !d.data.files.some((f) => f.path === q.path) ? `/repos/${repo}/deleted${qs({ q: q.path })}` : null);
  const f = d.data?.files.find((x) => x.path === q.path) ?? linked.data?.files.find((x) => x.path === q.path) ?? (!q.path && matchMedia("(min-width: 768px)").matches ? d.data?.files[0] : undefined);
  const [why, setWhy] = useState(false);
  return (
    <div className="flex h-full min-h-0 max-md:flex-col">
      <aside className="flex w-[400px] shrink-0 flex-col border-r border-line bg-panel max-md:h-72 max-md:w-full" aria-label="Deleted files">
        <div className="space-y-2 border-b border-line p-3">
          <input className="field w-full" placeholder="Name or folder of the lost file" aria-label="Find a deleted file" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="flex items-center justify-between gap-2"><select className="field" aria-label="Where to look" value={scope} onChange={(e) => setScope(e.target.value)}><option value="all">All branches and tags</option><option value="head">Current branch only</option></select><button className="link" onClick={() => setWhy(true)}>What can be found?</button></div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto" data-testid="deleted-list">
          {d.data?.shallow && <p className="p-3 text-amber">This clone is shallow. Files deleted before its first commit cannot be found here.</p>}
          {d.error ? <Problem error={d.error} retry={() => d.refetch()} /> : !d.data ? <Skeleton rows={8} /> : !d.data.files.length ? <Empty>{needle ? "No deleted file matches. Try part of the name, or look in all branches." : "Nothing has been deleted in this history."}</Empty>
            : d.data.files.map((x) => (
              <button key={x.path} className="row-btn border-b border-b-line/50" aria-current={x.path === (q.path ?? f?.path)} onClick={() => go(to(repo, "recovery", { tab: "deleted", path: x.path }))}>
                <span className="flex"><PathName path={x.path} /></span><span className="flex justify-between gap-2 text-[12.5px] text-dim"><span className="truncate">Deleted by {x.deleted_by.author}</span><span className="shrink-0">{date(x.deleted_by.time)}</span></span>
              </button>))}
        </div>
        <div className="flex items-center justify-between border-t border-line px-3 py-1.5 text-dim"><span>{plural(d.data?.total ?? 0, "deleted file")}</span>{(d.data?.total ?? 0) > 100 && <span className="flex gap-1"><button className="btn quiet" disabled={!page} onClick={() => setPage(page - 1)}>Newer</button><button className="btn quiet" disabled={(page + 1) * 100 >= d.data!.total} onClick={() => setPage(page + 1)}>Older</button></span>}</div>
      </aside>
      <section className="min-w-0 flex-1" aria-label="Deleted file">{f ? <Case key={f.path} repo={repo} f={f} /> : q.path && (linked.isFetching || !d.data) ? <Skeleton /> : <Empty>{q.path ? "That file is not among the deleted files. It may still exist, or have been renamed." : "Choose a file to see its last content, who removed it and every earlier version."}</Empty>}</section>
      {why && <Modal title="What can be found" close={() => setWhy(false)}><div className="space-y-3 p-5">
        <p>The search covers every commit that a branch, a remote branch, a tag or HEAD can reach. A file counts as deleted when it is missing from the current branch and the last thing that happened to it was a deletion. Renamed files are not listed.</p>
        <p>These cannot be found here:</p>
        <ul className="list-disc space-y-1.5 pl-5"><li>Files that were never committed. Git has no copy of them.</li><li>Commits that nothing points at any more, for example after a reset or a deleted branch. Git may still hold them for a while. In the original repository, <span className="hash">git reflog</span> or <span className="hash">git fsck --lost-found</span> lists them; give one a branch and refresh to see it here.</li><li>Objects that Git has already garbage-collected. Those are gone.</li><li>History that a shallow clone left out. Fetch it with <span className="hash">git fetch --unshallow</span>.</li></ul>
      </div></Modal>}
    </div>
  );
}

function Case({ repo, f }: { repo: string; f: Deleted }) {
  const [tab, setTab] = useState<"content" | "versions" | "related">("content");
  const by = f.deleted_by;
  const v = useGet<FileView>(f.last_commit ? `/repos/${repo}/file${qs({ commit: f.last_commit, path: f.path })}` : null);
  const h = useGet<{ versions: import("../api").Version[] }>(`/repos/${repo}/history${qs({ commit: by.oid, path: f.path })}`);
  const rel = useGet<import("../api").CommitFull>(tab === "related" ? `/repos/${repo}/commits/${by.oid}` : null);
  const kept = h.data?.versions.filter((x) => x.change.status !== "D") ?? [];
  const recover = (commit: string, path: string) => { addPick({ repo, commit, path }); go(to(repo, "recovery", { tab: "recover" })); };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="space-y-3 border-b border-line px-5 pt-4">
        <h2 className="hash text-[17px] [overflow-wrap:anywhere]">{f.path}</h2>
        <p>Deleted {when(by.time, by.date)} by {by.author} in <button className="link" onClick={() => go(to(repo, "commits", { sel: by.oid, file: f.path }))}>{by.summary}</button>
          <span className="text-dim">{f.size !== null && ` It held ${bytes(f.size)}${f.binary ? "" : ` in ${plural(f.lines, "line")}`}.`}{f.siblings > 0 && ` ${plural(f.siblings, "other file")} went in the same commit.`}</span></p>
        {f.still_on.length > 0 && <p className="text-green">Still present on {f.still_on.join(", ")}.</p>}
        <div className="flex flex-wrap gap-2">
          {f.last_commit && <><button className="btn main" onClick={() => recover(f.last_commit!, f.path)}>Recover last version</button><Download href={rawUrl(repo, f.last_commit, f.path)} /></>}
          {kept.length > 1 && <button className="btn" onClick={() => go(to(repo, "compare", { from: kept[1].oid, to: kept[0].oid, old: kept[1].change.path, new: kept[0].change.path }))}>Compare last two versions</button>}
          <button className="btn" onClick={() => go(to(repo, "time", { ref: "*", at: by.oid }))}>Travel to the deletion</button>
        </div>
        <Tabs label="Deleted file views" value={tab} set={setTab} items={[["content", "Last content"], ["versions", "All versions"], ["related", "Deleted alongside"]]} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === "versions" ? <VersionList repo={repo} at={by.oid} path={f.path} onRecover={(x) => recover(x.oid, x.change.path)} />
          : tab === "related" ? (rel.data ? <div className="py-2">{rel.data.diff.changes.filter((c) => c.path !== f.path).map((c) => <button key={c.path} className="row-btn flex items-center gap-3" onClick={() => go(to(repo, "commits", { sel: by.oid, file: c.path }))}><span className="w-20 text-dim">{c.status === "D" ? "Deleted" : c.status === "A" ? "Added" : c.status === "R" ? "Renamed" : "Changed"}</span><PathName path={c.path} old={c.old_path} /><span className="ml-auto"><Delta a={c.adds} d={c.dels} binary={c.binary} /></span></button>)}{rel.data.diff.files === 1 && <Empty>Nothing else changed in that commit.</Empty>}</div> : <Skeleton />)
          : v.error ? <Problem error={v.error} /> : v.data ? <Preview repo={repo} f={v.data} /> : f.last_commit ? <Skeleton /> : <Empty>The commit before the deletion is not available in this clone.</Empty>}
      </div>
    </div>
  );
}

// ---------- recovery workflow ----------
interface Item { path: string; commit: string; size: number; sha256: string; target: string; exists: boolean; identical: boolean; uncommitted: boolean; action: string; note: string | null; binary: boolean }
interface Plan { id: string; kind: string; root: string; items: Item[]; expires: number; confirm_phrase: string | null; writes: number; bytes: number }
interface Outcome { path: string; target: string; commit: string; action: string; outcome: string; detail: string | null; blob: string; sha256: string; verified: boolean; backup: string | null }
const WORD: Record<string, string> = { write: "Create", rename: "Create under a new name", skip: "Skip", overwrite: "Back up, then replace", blocked: "Blocked" };

function Step({ n, title, done, children }: { n: number; title: string; done: boolean; children: React.ReactNode }) {
  return <section className="grid grid-cols-[28px_1fr] gap-x-3"><div className="flex flex-col items-center"><span className={`grid size-7 place-items-center rounded-full border text-[13px] ${done ? "border-green text-green" : "border-line text-dim"}`}>{done ? <Check size={15} /> : n}</span><span className="w-px flex-1 bg-line" /></div><div className="min-w-0 pb-6"><h2 className="mb-3 leading-7">{title}</h2>{children}</div></section>;
}

function Recover({ repo }: { repo: Repo }) {
  const id = repo.id;
  const picks = useBasket(id);
  const cfg = useGet<Config>("/config");
  const qc = useQueryClient();
  const [show, setShow] = useState<Pick | null>(null);
  const [kind, setKind] = useState<"export" | "directory" | "worktree">("export");
  const [folder, setFolder] = useState("");
  const [clash, setClash] = useState("rename");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [phrase, setPhrase] = useState("");
  const [inRepo, setInRepo] = useState(false);
  const [done, setDone] = useState<Outcome[] | null>(null);
  const [rev, setRev] = useState("HEAD"), [path, setPath] = useState("");
  const typed = useDebounced(path.trim());
  const found = useGet<{ files: [string, number, number, number][] }>(typed.length > 1 ? `/repos/${id}/state?commit=${encodeURIComponent(rev)}` : null, { staleTime: 60_000 });
  const hits = found.data?.files.filter((f) => f[0].toLowerCase().includes(typed.toLowerCase())).slice(0, 8) ?? [];
  useEffect(() => { setPlan(null); setErr(null); setPhrase(""); }, [picks, kind, folder, clash]);
  const seen = useGet<FileView>(show ? `/repos/${id}/file${qs({ commit: show.commit, path: show.path })}` : null);
  const run = async <T,>(f: () => Promise<T>) => { setBusy(true); setErr(null); try { return await f(); } catch (e) { setErr(e as ApiError); } finally { setBusy(false); } };
  const preview = async () => { const p = await run(() => post<Plan>(`/repos/${id}/recovery/plan`, { items: picks.map((p) => ({ commit: p.commit, path: p.path })), kind, folder: kind === "directory" ? folder : undefined, on_conflict: clash })); if (p) { setPlan(p); setPhrase(""); } };
  const confirm = async () => {
    const o = await run(() => post<Outcome[]>("/recovery/execute", { plan: plan!.id, confirm: true, phrase }));
    if (o) { setInRepo(plan!.kind === "worktree"); setDone(o); basket.set((b) => b.filter((p) => !picks.some((pick,i) => pick === p && (o[i]?.verified || o[i]?.outcome === "skipped")))); qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("/recovery/log") }); } else setPlan(null);
  };
  const addNamed = async () => { const c = await run(() => fetch(`/api/repos/${id}/file${qs({ commit: rev, path: path.trim() })}`).then(async (r) => { const b = await r.json(); if (!r.ok) throw new ApiError(b.error.message, b.error.hint, r.status); return b as FileView; })); if (c) { addPick({ repo: id, commit: c.commit, path: c.path }); setPath(""); } };

  if (done) {
    const ok = done.filter((d) => d.verified).length, bad = done.filter((d) => d.outcome === "failed" || d.outcome === "blocked").length;
    return <div className="h-full overflow-auto p-6" data-testid="result"><div className="max-w-3xl space-y-4">
      <h1 className="flex items-center gap-3">{bad ? <CircleAlert className="text-red" /> : <ShieldCheck className="text-green" />}{ok ? `${plural(ok, "file")} recovered and verified` : "No files were written"}</h1>
      {bad > 0 && <p className="text-red">{plural(bad, "file")} could not be recovered. The reasons are listed below.</p>}
      <ul className="panel divide-y divide-line">{done.map((d, i) => (
        <motion.li key={i} initial={still() ? false : { opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(i, 12) * 0.05, duration: 0.24 }} className="space-y-1 p-4">
          <p className="flex flex-wrap items-center gap-2"><span className={d.verified ? "text-green" : d.outcome === "skipped" ? "text-dim" : "text-red"}>{d.verified ? "Recovered" : d.outcome === "skipped" ? "Skipped" : "Not recovered"}</span><span className="hash [overflow-wrap:anywhere]">{inRepo ? d.target : `recovered/${d.target}`}</span></p>
          <p className="flex flex-wrap items-center gap-x-4 text-dim">From commit <button className="link hash" onClick={() => go(to(id, "commits", { sel: d.commit }))}>{short(d.commit)}</button><button className="link" onClick={() => go(to(id, "observatory", { sel: d.commit }))}>Show it in the 3D graph</button><button className="link" onClick={() => go(to(id, "lens", { path: d.path, at: d.commit }))}>See the life of the file</button></p>
          {d.detail && <p className="text-dim">{d.detail}</p>}{d.backup && <p>The earlier file was saved to <span className="hash [overflow-wrap:anywhere]">{d.backup}</span></p>}
          {d.verified && <p className="hash text-dim [overflow-wrap:anywhere]">sha256 {d.sha256}<br />Matches Git object {d.blob}</p>}
        </motion.li>))}</ul>
      <div className="flex gap-2"><button className="btn main" onClick={() => { setDone(null); setPlan(null); }}>Recover other files</button><button className="btn" onClick={() => go(to(id, "recovery", { tab: "log" }))}>Open recovery log</button></div>
    </div></div>;
  }
  const radio = (k: typeof kind, title: string, text: string, off?: boolean) => (
    <label className={`flex gap-3 rounded-lg border p-3 ${kind === k ? "border-cyan" : "border-line"} ${off ? "opacity-60" : "cursor-pointer"}`}><input type="radio" name="dest" className="mt-1 size-4 accent-(--cyan)" checked={kind === k} disabled={off} onChange={() => setKind(k)} /><span><span className="block font-semibold">{title}</span><span className="text-dim">{text}</span></span></label>
  );
  const wtOff = cfg.data && !cfg.data.allow_worktree_restore;
  return (
    <div className="h-full overflow-auto p-6"><div className="max-w-3xl">
      <Step n={1} title={`Choose files from ${repo.name}`} done={picks.length > 0}>
        <div className="flex flex-wrap items-start gap-2">
          <RevPicker repo={id} label="Commit" value={rev} set={setRev} />
          <form className="relative flex min-w-0 flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); if (path.trim()) addNamed(); }}>
            <input className="field min-w-0 flex-1" aria-label="File path" placeholder="File path at that commit" value={path} onChange={(e) => setPath(e.target.value)} /><button className="btn" disabled={!path.trim() || busy}>Add file</button>
            {typed.length > 1 && path && <div className="panel absolute left-0 top-9 z-20 max-h-64 w-full overflow-auto shadow-(--shadow)">{found.isFetching ? <div className="p-3"><Spinner /></div> : hits.length ? hits.map((f) => <button type="button" key={f[0]} className="row-btn hash" onClick={() => setPath(f[0])}>{f[0]}</button>) : <p className="p-3 text-dim">No file with that name at this commit. Deleted files are under “Deleted files”.</p>}</div>}
          </form>
        </div>
        {picks.length > 0 && <ul className="panel mt-3 divide-y divide-line" data-testid="picks">{picks.map((p) => <li key={p.commit + p.path} className="flex flex-wrap items-center gap-2 px-3 py-1.5"><PathName path={p.path} /><span className="text-dim">from</span><Hash oid={p.commit} onClick={() => go(to(id, "commits", { sel: p.commit }))} /><span className="ml-auto flex gap-1"><button className="btn quiet" onClick={() => setShow(p)}>Preview</button><Download href={rawUrl(id, p.commit, p.path)} /><button className="btn quiet icon" aria-label={`Remove ${p.path} from the list`} onClick={() => dropPick(p)}><Trash2 size={15} /></button></span></li>)}</ul>}
      </Step>
      <Step n={2} title="Choose where they go" done={!!plan}>
        <fieldset className="grid gap-2"><legend className="sr-only">Destination</legend>
          {radio("export", "New recovery folder", "A fresh, dated folder inside your recovered folder. Nothing existing can be touched.")}
          {radio("directory", "Folder you name", "A folder of your choice inside the recovered folder.")}
          {kind === "directory" && <input className="field ml-10" aria-label="Folder name" placeholder="for example: lost-scripts/june" value={folder} onChange={(e) => setFolder(e.target.value)} />}
          {radio("worktree", "Back into the repository", wtOff ? "Switched off. Set GTM_ALLOW_WORKTREE_RESTORE=true and GTM_REPOS_MODE=rw in .env, then restart." : "Writes to your working files. The Git index, branches and commits stay as they are.", wtOff)}
        </fieldset>
        {kind !== "export" && <label className="mt-3 flex flex-wrap items-center gap-2">If a file already exists<select aria-label="If a file already exists" className="field" value={clash} onChange={(e) => setClash(e.target.value)}><option value="rename">keep it and use a new name</option><option value="skip">keep it and skip mine</option><option value="overwrite">back it up, then replace it</option></select></label>}
      </Step>
      <Step n={3} title="Check the preview" done={!!plan}>
        {!plan ? <><p className="mb-3 text-dim">The preview reads both sides and looks for conflicts. It writes nothing.</p><button className="btn main" disabled={!picks.length || busy || (kind === "directory" && !folder.trim())} onClick={preview}>{busy && <Spinner />}Preview recovery</button></>
          : <div className="panel overflow-x-auto" data-testid="plan"><table className="w-full text-left"><thead className="text-dim"><tr className="[&_th]:px-3 [&_th]:py-2 [&_th]:font-normal"><th>What happens</th><th>File</th><th>Size</th></tr></thead><tbody>
            {plan.items.map((i, k) => <tr key={k} className="border-t border-line align-top [&_td]:px-3 [&_td]:py-2"><td className={i.action === "overwrite" ? "text-amber" : i.action === "blocked" ? "text-red" : i.action === "skip" ? "text-dim" : "text-green"}>{WORD[i.action]}</td>
              <td><span className="hash [overflow-wrap:anywhere]">{plan.kind === "worktree" ? "" : "recovered/"}{i.target || i.path}</span>{i.note && <p className="flex gap-1.5 text-dim">{(i.uncommitted || i.action === "blocked") && <FileWarning size={15} className="mt-0.5 shrink-0 text-amber" />}{i.note}</p>}<p className="text-dim">from {short(i.commit)}, sha256 {i.sha256.slice(0, 12)}…</p></td><td className="whitespace-nowrap">{bytes(i.size)}</td></tr>)}
          </tbody></table></div>}
        {err && <Problem error={err} />}
      </Step>
      {plan && <Step n={4} title="Confirm" done={false}>
        {plan.writes === 0 ? <p>There is nothing to write. {plan.items.some((i) => i.action === "blocked") ? "Every file is blocked. Choose another destination." : "The files are already there, or were skipped."}</p> : <div className="space-y-3">
          <p>{plural(plan.writes, "file")} will be written to {plan.root}. Each one is read back and compared with the Git object.</p>
          {plan.confirm_phrase && <label className="block space-y-1"><span>This changes files in place. Type <span className="font-semibold">{plan.confirm_phrase}</span> to confirm.</span><input className="field block w-72" value={phrase} onChange={(e) => setPhrase(e.target.value)} /></label>}
          <div className="flex gap-2"><button className="btn main" disabled={busy || (!!plan.confirm_phrase && phrase.trim() !== plan.confirm_phrase)} onClick={confirm}>{busy && <Spinner />}Recover {plural(plan.writes, "file")}</button><button className="btn" onClick={() => setPlan(null)}>Back</button></div>
        </div>}
      </Step>}
      {show && <Modal wide title={show.path} close={() => setShow(null)}><div className="h-[70vh]">{seen.error ? <Problem error={seen.error} /> : seen.data ? <Preview repo={id} f={seen.data} /> : <Skeleton />}</div></Modal>}
    </div></div>
  );
}

interface Entry { id: number; at: number; commit: string; path: string; destination: string; action: string; outcome: string; detail: string | null; sha256: string; backup: string | null }
function Log({ repo }: { repo: string }) {
  const l = useGet<Entry[]>(`/recovery/log?repo=${repo}`);
  if (l.error) return <Problem error={l.error} retry={() => l.refetch()} />;
  if (!l.data) return <Skeleton />;
  if (!l.data.length) return <Empty>Nothing has been recovered from this repository yet. Every attempt will be recorded here, including the ones that fail.</Empty>;
  return <div className="h-full overflow-auto p-5"><div className="mb-3 flex gap-2">{["csv", "json", "md"].map((x) => <Download key={x} href={`/api/repos/${repo}/export/recovery.${x}`}>{x === "md" ? "Markdown" : x.toUpperCase()}</Download>)}</div>
    <table className="w-full text-left" data-testid="log"><thead className="text-dim"><tr className="[&_th]:px-2 [&_th]:py-2 [&_th]:font-normal"><th>When</th><th>Outcome</th><th>File</th><th>Destination</th><th>From</th></tr></thead><tbody>{l.data.map((e) => <tr key={e.id} className="border-t border-line align-top [&_td]:px-2 [&_td]:py-2"><td className="whitespace-nowrap">{when(e.at)}</td><td className={e.outcome === "recovered" ? "text-green" : e.outcome === "failed" ? "text-red" : "text-dim"}>{e.outcome}</td><td className="hash [overflow-wrap:anywhere]">{e.path}</td><td className="hash [overflow-wrap:anywhere]">{e.destination}{e.detail && <p className="font-sans text-dim">{e.detail}</p>}{e.backup && <p className="font-sans text-dim">Backup: {e.backup}</p>}</td><td><Hash oid={e.commit} onClick={() => go(to(repo, "commits", { sel: e.commit }))} /></td></tr>)}</tbody></table></div>;
}
