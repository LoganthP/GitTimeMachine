import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronRight, File, FileSymlink, Folder, FolderOpen, Package } from "lucide-react";
import { motion } from "motion/react";
import { useMemo, useRef, useState } from "react";
import { qs, rawUrl, useGet, type CommitFull, type FileView, type Repo, type RepoState, type Version } from "../api";
import { bytes, date, plural, short, when } from "../format";
import { highlight } from "../parts/highlight";
import { Delta, Download, Empty, Hash, Problem, RevPicker, Section, Skeleton, Spinner, Status, Tabs } from "../parts/ui";
import { addPick, copy, go, say, still, to, useRoute } from "../store";

interface Entry { name: string; path: string; kind: "dir" | "file" | "symlink" | "submodule"; oid: string; size: number | null; last: { oid: string; time: number; author: string } | null }
const ICON = { dir: Folder, file: File, symlink: FileSymlink, submodule: Package };

function Level({ repo, at, dir, depth, current, open }: { repo: string; at: string; dir: string; depth: number; current: string; open: (p: string) => void }) {
  const t = useGet<{ total: number; entries: Entry[] }>(`/repos/${repo}/tree${qs({ commit: at, path: dir })}`, { staleTime: 60_000 });
  const [n, setN] = useState(300);
  if (t.error) return <Problem error={t.error} />;
  if (!t.data) return <div style={{ paddingLeft: depth * 14 + 14 }} className="py-1"><Spinner /></div>;
  return (
    <motion.ul role={depth ? "group" : "tree"} aria-label={depth ? undefined : "Files at this commit"} initial={still() || !depth ? false : { height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} transition={{ duration: 0.2 }} className="overflow-hidden">
      {t.data.entries.slice(0, n).map((e) => <Node key={e.path} {...{ e, repo, at, depth, current, open }} />)}
      {t.data.entries.length > n && <li><button className="btn m-2" onClick={() => setN(n + 500)}>Show more of {t.data.total}</button></li>}
      {!t.data.entries.length && <li className="p-3 text-dim">This commit has no files.</li>}
    </motion.ul>
  );
}
function Node({ e, repo, at, depth, current, open }: { e: Entry; repo: string; at: string; depth: number; current: string; open: (p: string) => void }) {
  const [on, setOn] = useState(current.startsWith(`${e.path}/`));
  const I = e.kind === "dir" && on ? FolderOpen : ICON[e.kind];
  return (
    <li role="treeitem" aria-expanded={e.kind === "dir" ? on : undefined} aria-selected={current === e.path}>
      <button className="row-btn flex items-center gap-2 !py-1" aria-current={current === e.path} style={{ paddingLeft: depth * 14 + 10 }} title={e.kind === "submodule" ? "Submodule. Its files live in another repository and are not fetched." : e.path}
        onClick={() => (e.kind === "dir" ? setOn(!on) : e.kind === "submodule" ? say(`${e.name} is a submodule. Its files live in another repository and are not fetched.`) : open(e.path))}>
        <ChevronRight size={13} className={`shrink-0 text-dim transition-transform duration-200 ${e.kind !== "dir" ? "invisible" : on ? "rotate-90" : ""}`} /><I size={15} className={e.kind === "dir" ? "shrink-0 text-indigo" : "shrink-0 text-dim"} />
        <span className="min-w-0 flex-1 truncate">{e.name}</span>{e.last && <span className="shrink-0 text-[12px] text-dim" title={`Last changed by ${e.last.author}`}>{date(e.last.time)}</span>}
      </button>
      {on && e.kind === "dir" && <Level repo={repo} at={at} dir={e.path} depth={depth + 1} current={current} open={open} />}
    </li>
  );
}

export function CodeLines({ text, path, gutter, line }: { text: string; path: string; gutter?: (i: number) => React.ReactNode; line?: number }) {
  const html = useMemo(() => { const h = highlight(text, path); if (h.length > 1 && text.endsWith("\n")) h.pop(); return h; }, [text, path]);
  const box = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({ count: html.length, getScrollElement: () => box.current, estimateSize: () => 20, overscan: 30 });
  return (
    <div ref={box} className="h-full overflow-auto" tabIndex={0} aria-label="File content" data-testid="code">
      <div className="code relative" style={{ height: v.getTotalSize() }}>
        {v.getVirtualItems().map((it) => (
          <div key={it.key} ref={v.measureElement} data-index={it.index} className={`absolute inset-x-0 top-0 flex ${line === it.index + 1 ? "bg-raise" : ""}`} style={{ transform: `translateY(${it.start}px)` }}>
            {gutter?.(it.index)}<span className="w-12 shrink-0 select-none pr-3 text-right text-dim">{it.index + 1}</span><span className="min-w-0 flex-1 whitespace-pre-wrap pr-4 [overflow-wrap:anywhere]" dangerouslySetInnerHTML={{ __html: html[it.index] || " " }} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function Preview({ repo, f }: { repo: string; f: FileView }) {
  if (f.lfs) return <Empty>This is a Git LFS pointer. Git stores only this short text; the large file lives on an LFS server and is not available here.<pre className="code mt-3 text-text">{f.text}</pre></Empty>;
  if (f.symlink) return <Empty>This is a symbolic link to <span className="hash text-text">{f.text}</span></Empty>;
  if (f.image) return <div className="p-5"><img src={rawUrl(repo, f.commit, f.path, true)} alt={`${f.path} at this commit`} className="max-h-[70vh] max-w-full rounded border border-line bg-raise" /></div>;
  if (f.binary) return <Empty>This is a binary file ({bytes(f.size)}), so there is no text to show. You can download it.</Empty>;
  if (f.too_large) return <Empty>This file is {bytes(f.size)}, too large to show here. You can download it.</Empty>;
  if (!f.text) return <Empty>This file is empty.</Empty>;
  return <CodeLines text={f.text} path={f.path} />;
}

interface BlameData { text: string; hunks: { start: number; lines: number; commit: string; orig_path: string | null; orig_start: number }[]; commits: Record<string, { author: string; email: string; time: number; summary: string; previous: string | null }> }
function Origins({ repo, at, path }: { repo: string; at: string; path: string }) {
  const b = useGet<BlameData>(`/repos/${repo}/blame${qs({ commit: at, path })}`, { staleTime: Infinity });
  const [sel, setSel] = useState<number | null>(null);
  const map = useMemo(() => { const m: number[] = []; b.data?.hunks.forEach((h, i) => { for (let k = 0; k < h.lines; k++) m[h.start - 1 + k] = i; }); return m; }, [b.data]);
  const range = useMemo(() => { const t = Object.values(b.data?.commits ?? {}).map((c) => c.time); return [Math.min(...t), Math.max(...t)]; }, [b.data]);
  if (b.error) return <Problem error={b.error} />;
  if (!b.data) return <div><p className="px-4 pt-4 text-dim">Tracing each line back to its commit. Long histories take a while.</p><Skeleton /></div>;
  const d = b.data, h = sel === null ? null : d.hunks[sel], c = h && d.commits[h.commit];
  return (
    <div className="flex h-full min-h-0 flex-col">
      {h && c && <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-panel px-4 py-2" data-testid="origin">
        <span className="font-semibold">{c.summary}</span><span className="text-dim">{c.author}, {when(c.time)}</span>
        <span className="text-dim">{plural(h.lines, "line")}{h.orig_path && h.orig_path !== path ? `, then in ${h.orig_path}` : ""}</span>
        <span className="ml-auto flex flex-wrap gap-2"><button className="btn" onClick={() => go(to(repo, "commits", { sel: h.commit, file: h.orig_path ?? path }))}>Open commit</button>
          {c.previous && <button className="btn" title="Trace the same file as it was before this change" onClick={() => go(to(repo, "files", { at: c.previous, path: h.orig_path ?? path, tab: "origins" }))}>Trace before this change</button>}</span>
      </div>}
      <div className="min-h-0 flex-1"><CodeLines text={d.text} path={path} gutter={(i) => {
        const x = map[i], k = d.hunks[x], m = k && d.commits[k.commit];
        if (!m) return null;
        const first = k.start - 1 === i, age = range[1] > range[0] ? (m.time - range[0]) / (range[1] - range[0]) : 1;
        return <button className={`flex w-64 shrink-0 gap-2 truncate border-r-[3px] px-2 text-left font-sans text-[12px] hover:bg-raise max-md:w-28 ${sel === x ? "bg-raise" : ""} ${first ? "border-t border-t-line" : ""}`} style={{ borderRightColor: `color-mix(in srgb, var(--cyan) ${Math.round(age * 100)}%, var(--old))` }} aria-label={`Line ${i + 1}: ${m.summary}, ${m.author}`} title={m.summary} onClick={() => setSel(sel === x ? null : x)}>
          {first && <><span className="hash shrink-0 text-cyan">{short(k.commit).slice(0, 7)}</span><span className="min-w-0 flex-1 truncate">{m.author}</span><span className="shrink-0 text-dim max-md:hidden">{date(m.time)}</span></>}</button>;
      }} /></div>
    </div>
  );
}

export function VersionList({ repo, at, path, onRecover }: { repo: string; at: string; path: string; onRecover?: (v: Version) => void }) {
  const h = useGet<{ total: number; versions: Version[] }>(`/repos/${repo}/history${qs({ commit: at, path })}`);
  const [mark, setMark] = useState<Version | null>(null);
  if (h.error) return <Problem error={h.error} />;
  if (!h.data) return <Skeleton />;
  const pathOf = (v: Version) => v.change.path;
  return (
    <div className="h-full overflow-auto" data-testid="versions">
      <p className="px-4 py-3 text-dim">{plural(h.data.total, "change")}, renames followed. {mark ? <>Choose the version to compare with <span className="hash text-text">{short(mark.oid)}</span>, or <button className="link" onClick={() => setMark(null)}>cancel</button>.</> : "Choose “Compare” on two versions to see them side by side."}</p>
      {h.data.versions.map((v, i) => (
        <div key={v.oid} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line/60 px-4 py-2">
          <Status s={v.change.status} /><div className="min-w-0 flex-1 basis-60"><button className="link block max-w-full truncate" onClick={() => go(to(repo, "commits", { sel: v.oid, file: v.change.path }))}>{v.summary}</button><span className="text-dim">{v.author}, {date(v.time)}{v.change.old_path && `, from ${v.change.old_path}`}</span></div>
          <Delta a={v.change.adds} d={v.change.dels} binary={v.change.binary} /><Hash oid={v.oid} />
          {v.change.status !== "D" ? <span className="flex gap-1">
            <button className="btn quiet" aria-pressed={mark === v} onClick={() => { if (!mark) setMark(v); else if (mark === v) setMark(null); else { const [a, b] = v.seq < mark.seq ? [v, mark] : [mark, v]; go(to(repo, "compare", { from: a.oid, to: b.oid, old: pathOf(a), new: pathOf(b) })); } }}>Compare</button>
            <button className="btn quiet" onClick={() => go(to(repo, "files", { at: v.oid, path: pathOf(v) }))}>Open</button>
            <button className="btn quiet" onClick={() => (onRecover ? onRecover(v) : (addPick({ repo, commit: v.oid, path: pathOf(v) }), say("Added to the recovery list")))}>Recover</button></span>
            : <span className="text-red">{i === 0 ? "File deleted here" : "Deleted, added again later"}</span>}
        </div>
      ))}
      {h.data.total > h.data.versions.length && <p className="p-4 text-dim">The newest {h.data.versions.length} of {h.data.total} changes are listed.</p>}
      {!h.data.total && <Empty>No recorded change to this path is reachable from here.</Empty>}
    </div>
  );
}

/** Before a file is chosen: what this version is made of. */
function Landing({ repo, at, open }: { repo: string; at: string; open: (p: string) => void }) {
  const s = useGet<RepoState>(`/repos/${repo}/state${qs({ commit: at })}`, { staleTime: 60_000 }), c = useGet<CommitFull>(`/repos/${repo}/commits/${encodeURIComponent(at)}`);
  if (s.error) return <Problem error={s.error} retry={() => s.refetch()} />;
  if (!s.data) return <Skeleton rows={9} />;
  const F = s.data.files, big = [...F].sort((a, b) => b[1] - a[1]).slice(0, 10), fresh = [...F].sort((a, b) => b[3] - a[3]).slice(0, 10), top = Math.max(1, big[0]?.[1] ?? 1), kinds = new Map<string, number>();
  for (const f of F) { const n = f[0].slice(f[0].lastIndexOf("/") + 1), k = n.lastIndexOf(".") > 0 ? n.slice(n.lastIndexOf(".")) : "no extension"; kinds.set(k, (kinds.get(k) ?? 0) + 1); }
  const line = (f: RepoState["files"][0], right: string, w?: number) => <button key={f[0]} className="relative flex w-full items-baseline gap-3 border-t border-edge py-1.5 pl-2 text-left hover:text-cyan" onClick={() => open(f[0])}>{w !== undefined && <span className="absolute inset-y-1 left-0 rounded bg-indigo/20" style={{ width: `${w}%` }} />}<span className="hash relative min-w-0 flex-1 truncate">{f[0]}</span><span className="relative text-dim">{right}</span></button>;
  return <div className="space-y-6 overflow-auto p-6"><div><p className="figure text-[34px]">{plural(s.data.total, "file")}, {bytes(s.data.bytes)}</p>{c.data && <p className="mt-1 text-dim">as of {date(c.data.time)}, {c.data.summary}. Choose a file to read it exactly as it was.</p>}</div>
    <div className="grid gap-x-8 gap-y-6 xl:grid-cols-2"><Section title="Largest">{big.map((f) => line(f, bytes(f[1]), (f[1] / top) * 100))}</Section><Section title="Changed last">{fresh.map((f) => line(f, ""))}</Section></div>
    <Section title="Kinds of file"><p className="flex flex-wrap gap-x-5 gap-y-1">{[...kinds].sort((a, b) => b[1] - a[1]).slice(0, 18).map(([k, n]) => <span key={k}><span className="hash">{k}</span> <span className="text-dim">{n}</span></span>)}</p></Section></div>;
}
export function Files({ repo: { id: repo } }: { repo: Repo }) {
  const { q } = useRoute();
  const at = q.at ?? "HEAD", path = q.path ?? "", tab = (q.tab ?? "content") as "content" | "history" | "origins";
  const put = (p: Record<string, string | null | undefined>, r = false) => go(to(repo, "files", { ...q, ...p }), r);
  const f = useGet<FileView>(path ? `/repos/${repo}/file${qs({ commit: at, path })}` : null);
  const [filter, setFilter] = useState("");
  const matches = useGet<RepoState>(filter ? `/repos/${repo}/state${qs({commit:at})}` : null);
  const paths=matches.data?.files.filter(([p])=>p.toLowerCase().includes(filter.toLowerCase()))??[];
  const head = useGet<{ entries: Entry[] }>(path ? `/repos/${repo}/tree${qs({ commit: at, path: path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "" })}` : null);
  const last = head.data?.entries.find((e) => e.path === path)?.last;
  return (
    <div className="flex h-full min-h-0 max-md:flex-col">
      <aside className="flex w-80 shrink-0 flex-col border-r border-line bg-panel max-md:h-64 max-md:w-full" aria-label="Files">
        <div className="border-b border-line p-2"><RevPicker repo={repo} label="As of" value={at} set={(v) => put({ at: v })} /></div>
        <input aria-label="Search paths at this revision" type="search" className="field mx-2 mt-2" placeholder="Find a historical path" value={filter} onChange={e=>setFilter(e.target.value)}/>
        <div className="min-h-0 flex-1 overflow-auto py-1">{filter ? matches.error ? <Problem error={matches.error} retry={()=>matches.refetch()}/> : !matches.data ? <Skeleton/> : <>
          <p className="p-2 text-dim">{paths.length} matches in {matches.data.files.length} of {matches.data.total} files. Showing up to 300.</p>
          {paths.slice(0,300).map(([p])=><button key={p} className="row-btn hash break-all" onClick={()=>put({path:p,tab:"content"})}>{p}</button>)}
        </> : <Level key={at} repo={repo} at={at} dir="" depth={0} current={path} open={(p) => put({ path: p, tab: tab === "history" ? "content" : tab })} />}</div>
        <button className="btn quiet m-2" onClick={() => go(to(repo, "recovery", { tab: "deleted" }))}>Looking for a deleted file?</button>
      </aside>
      <section className="flex min-w-0 flex-1 flex-col" aria-label="File">
        {!path ? <Landing repo={repo} at={at} open={(p) => put({ path: p })} /> : <>
          <div className="space-y-1 border-b border-line px-4 pt-3">
            <div className="flex flex-wrap items-center gap-2"><h2 className="hash min-w-0 flex-1 [overflow-wrap:anywhere]">{path}</h2>
              {f.data && <><Download href={rawUrl(repo, at, path)} /><button className="btn" onClick={() => { addPick({ repo, commit: f.data!.commit, path }); go(to(repo, "recovery", { tab: "recover" })); }}>Recover this version</button></>}</div>
            {f.data && <p className="flex flex-wrap gap-x-4 text-dim"><span>{bytes(f.data.size)}</span>{f.data.text && !f.data.binary && <span>{plural(f.data.text.split("\n").length - (f.data.text.endsWith("\n") ? 1 : 0), "line")}</span>}{f.data.mode === "100755" && <span>executable</span>}{last && <span>Last changed <button className="link" onClick={() => go(to(repo, "commits", { sel: last.oid, file: path }))}>{date(last.time)}</button> by {last.author}</span>}<button className="link hash" title="Copy SHA-256" onClick={() => copy(f.data!.sha256, "SHA-256 copied")}>sha256 {f.data.sha256.slice(0, 12)}…</button></p>}
            <Tabs label="File views" value={tab} set={(t) => put({ tab: t }, true)} items={[["content", "Content"], ["history", "History"], ["origins", "Line origins"]]} />
          </div>
          <div className="min-h-0 flex-1">
            {tab === "history" ? <VersionList repo={repo} at={at} path={path} /> : f.error ? <><Problem error={f.error} />{f.error.status === 404 && <div className="flex gap-2 px-4"><button className="btn" onClick={() => put({ tab: "history" })}>Show its history</button><button className="btn" onClick={() => go(to(repo, "recovery", { tab: "deleted", path }))}>Look in deleted files</button></div>}</>
              : !f.data ? <Skeleton rows={12} /> : tab === "origins" ? <Origins key={at + path} repo={repo} at={f.data.commit} path={path} /> : <Preview repo={repo} f={f.data} />}
          </div></>}
      </section>
    </div>
  );
}
