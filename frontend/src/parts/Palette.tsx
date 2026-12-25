import { Archive, ArrowRight, Box, FileClock, FileText, FileX2, Folder, GitBranch, GitCommitHorizontal, Columns2, NotebookPen, Search, Tag, User, Waypoints, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { get, qs, useGet, type Capsule, type Commit, type Ref, type Refs, type Repo } from "../api";
import { ago, date, plural, short } from "../format";
import { GROUPS } from "../nav";
import { go, lately, momentOf, say, setTheme, still, to, useActionList } from "../store";
import { hits, score } from "./fuzzy";
import { useSaved, type Item } from "./Notebook";
import { Spinner, useDebounced } from "./ui";

interface Found { commits: Commit[]; commit_total: number; authors: { name: string; email: string }[]; files: string[]; deleted: string[]; past: string[]; refs: Ref[] }
interface Entry { id: string; group: string; label: string; note?: string; keys?: string; icon: LucideIcon; run: () => void; other?: [label: string, run: () => void]; also?: string; stay?: boolean; rank: number }
type Only = "all" | "commits" | "files" | "commands" | "repos" | "saved";
const TABS: [Only, string][] = [["all", "Everything"], ["commands", "Commands"], ["commits", "Commits"], ["files", "Files"], ["repos", "Repositories"], ["saved", "Saved"]];
const IN: Record<Only, RegExp> = { all: /./, commits: /^(Commits|Branches and tags|People)$/, files: /^(Files|Deleted files|Earlier paths)$/, commands: /(ommands|this view|Graph selection)$/, repos: /^Repositories$/, saved: /^(Investigations|Saved places|Time capsules|Recent comparisons|Recent graph selections)$/ };
const recent = (): string[] => { try { return JSON.parse(localStorage.getItem("gtm.commands") || "[]"); } catch { return []; } };
const Marked = ({ text, q }: { text: string; q: string }) => { if (!q) return <>{text}</>; const h = hits(text, q); return <>{[...text].map((c, i) => (h.has(i) ? <mark key={i} className="bg-transparent text-cyan">{c}</mark> : c))}</>; };

/** One box for everything: repositories, views, commits, branches, files past and present, saved work, and what can be done right now. */
export function Palette({ repo, close, notebook, where }: { repo?: Repo; close: () => void; notebook: () => void; where: (url: string) => string }) {
  const [text, setText] = useState(""), [at, setAt] = useState(0), [only, setOnly] = useState<Only>("all"), q = useDebounced(text.trim(), 160), w = text.trim(), id = repo?.id, here = useActionList();
  const repos = useGet<Repo[]>("/repos"), s = useGet<Found>(repo && q.length > 1 ? `/repos/${repo.id}/search${qs({ q })}` : null, { placeholderData: (p) => p }), saved = useSaved(id ?? "", !!id), caps = useGet<Capsule[]>(id ? `/repos/${id}/capsules` : null), refs = useGet<Refs>(id ? `/repos/${id}/refs` : null);
  const list = useRef<HTMLDivElement>(null), box = useRef<HTMLDialogElement>(null), input = useRef<HTMLInputElement>(null);
  useEffect(() => { box.current?.showModal(); }, []);
  const items = useMemo(() => {
    const out: Entry[] = [], put = (group: string, icon: LucideIcon, label: string, note: string | undefined, run: () => void, more: Partial<Entry> = {}) => { const r = Math.max(score(label, w), more.also ? score(more.also, w) * 0.8 : 0, more.rank ?? 0); if (!w || r > 0) out.push({ id: `${group}:${label}:${more.also ?? ""}:${out.length}`, group, icon, label, note, run, ...more, rank: r }); };
    const cmd = (label: string, note: string, run: () => void, more: Partial<Entry> = {}) => put("Commands", ArrowRight, label, note, run, more);
    for (const a of here) put(a.group ?? "In this view", a.group ? Waypoints : ArrowRight, a.label, a.note, a.run);
    const has = (l: string) => here.some((a) => a.label === l), find = (what: Only) => () => { setOnly(what); setText(""); input.current?.focus(); };
    cmd("Open repository", "choose one", find("repos"), { stay: true, also: "switch project" });
    if (id) {
      const m = momentOf(id), chosen = (label: string, note: string, q: Record<string, string>) => { if (!has(label)) cmd(label, m ? `${note} ${short(m)}` : "choose a commit first", () => { if (!m) return say("Choose a commit first, then run this again", true); go(to(id, "observatory", { sel: m, ...q })); }); };
      cmd("Find commit", "by message, person or hash", find("commits"), { stay: true, also: "search commits" }); cmd("Find file", "today's, earlier and deleted ones", find("files"), { stay: true, also: "search files path" });
      for (const g of GROUPS) for (const [v, n, says] of g.views) cmd(`Open ${n}`, says, () => go(to(id, v)), { also: { time: "time machine", graph: "2D graph flat", observatory: "3D graph webgl", analytics: "statistics analytics", lens: "file history blame", recovery: "deleted restore" }[v] });
      cmd("Compare commits", "choose two versions", () => go(to(id, "compare"))); cmd("Compare uncommitted changes", "HEAD with the files on disk", () => go(to(id, "compare", { from: "HEAD", to: "WORKTREE" })));
      chosen("Focus selected node", "in the 3D graph,", {}); chosen("Trace branch", "the line of", { rel: "line" }); chosen("Trace ancestry", "everything before", { rel: "ancestors" });
      if (!has("Start historical replay") && !has("Pause the replay")) cmd("Start historical replay", "in the 3D graph", () => go(to(id, "observatory", { play: 1 })));
      cmd("Find deleted files", "Recovery", () => go(to(id, "recovery", { tab: "deleted" }))); cmd("Open recovery center", "files waiting to be restored", () => go(to(id, "recovery", { tab: "recover" })));
      const newest = (all: Item[]) => all.filter((i) => i.kind === "investigation").sort((a, b) => b.updated - a.updated)[0], last = newest(saved.data ?? []); cmd("Resume saved investigation", last ? last.name : saved.data ? "none saved yet" : "", async () => { const last = newest(saved.data ?? (await get<Item[]>(`/repos/${id}/saved`))); if (!last) return say("No investigation is saved yet. Start one in the notebook", true); const p = last.data.places?.at(-1); if (p) go(p.url); notebook(); });
      cmd("Open the notebook", "saved places and investigations", notebook, { keys: "B" });
    }
    cmd("Show all repositories", "home", () => go("/repositories")); cmd("Show the start page", "the landing page", () => go("/")); cmd("Compare two repositories", "side by side", () => go("/pair"));
    cmd("Switch theme", "dark or light", () => { const d = document.documentElement.dataset.theme === "dark" ? "light" : "dark"; setTheme(d); say(`Theme is now ${d}`); }); for (const [t, l] of [["dark", "to dark"], ["light", "to light"], ["system", "to match the system"]] as const) cmd(`Change theme ${l}`, "display", () => { setTheme(t); say(t === "system" ? "The theme follows the system" : `Theme is now ${t}`); }); cmd("Open settings", "settings and shortcuts", () => go("/settings"), { keys: "?" });
    if (!w) { const old = recent(); for (const l of [...old].reverse()) { const i = out.findIndex((c) => c.label === l && c.group === "Commands"); if (i >= 0) out.unshift({ ...out.splice(i, 1)[0], group: "Recent commands" }); } }
    if (id) {
      for (const i of saved.data ?? []) if (i.kind === "investigation") put("Investigations", NotebookPen, i.name, `${plural(i.data.places?.length ?? 0, "place")}, ${ago(i.updated)}`, () => { const p = i.data.places?.at(-1); if (p) go(p.url); notebook(); }, { also: i.data.notes }); else if (i.kind === "bookmark" && i.data.url) put("Saved places", i.data.url.includes("/observatory") ? Box : Folder, i.name, i.name === i.data.where ? ago(i.updated) : i.data.where, () => go(i.data.url!), { also: i.data.where });
      for (const c of caps.data ?? []) put("Time capsules", Archive, c.name, `${short(c.oid)}, ${date(c.time)}`, () => go(to(id, "time", { ref: "*", at: c.oid })), { also: `${c.tags} ${c.description}`, other: ["open in 3D", () => go(to(id, "observatory", { sel: c.oid }))] });
      for (const l of lately(id)) put(l.kind === "comparison" ? "Recent comparisons" : "Recent graph selections", l.kind === "comparison" ? Columns2 : Waypoints, where(l.url), ago(l.at), () => go(l.url));
      if (w && s.data && q.length > 1) {
        const three = (oid: string): Entry["other"] => ["open in 3D", () => go(to(id, "observatory", { sel: oid }))];
        for (const x of s.data.commits) put("Commits", GitCommitHorizontal, x.summary, `${short(x.oid)}, ${x.author}, ${date(x.time)}`, () => go(to(id, "commits", { sel: x.oid })), { rank: 30, other: three(x.oid), also: x.oid });
        if (s.data.commit_total > s.data.commits.length) put("Commits", Search, `Show all ${s.data.commit_total} commits`, "", () => go(to(id, "commits", { q })), { rank: 29 });
        for (const x of s.data.files) put("Files", FileText, x, "", () => go(to(id, "files", { path: x })), { rank: 25, other: ["see its life", () => go(to(id, "lens", { path: x }))] });
        for (const x of s.data.deleted) put("Deleted files", FileX2, x, "can be recovered", () => go(to(id, "recovery", { tab: "deleted", path: x })), { rank: 24, other: ["see its life", () => go(to(id, "lens", { path: x }))] });
        for (const x of s.data.past) put("Earlier paths", FileClock, x, "renamed, or on another branch", () => go(to(id, "commits", { path: x })), { rank: 22, other: ["see its life", () => go(to(id, "lens", { path: x }))] });
        for (const x of s.data.authors) put("People", User, x.name, x.email, () => go(to(id, "commits", { author: x.email || x.name })), { rank: 20, also: x.email });
      }
      if (w || only === "commits") for (const x of refs.data?.refs ?? []) put("Branches and tags", x.kind === "tag" ? Tag : GitBranch, x.name, x.kind === "remote" ? "remote branch" : x.kind, () => go(to(id, "graph", { sel: x.oid, mode: x.kind === "tag" ? "ancestors" : "branch" })), { other: ["open in 3D", () => go(to(id, "observatory", { sel: x.oid }))] });
    }
    for (const x of repos.data ?? []) if (x.id !== id || only === "repos") put("Repositories", Folder, x.name, x.location, () => go(to(x.id, "overview")), { other: ["open in 3D", () => go(to(x.id, "observatory"))] });
    const shown = out.filter((e) => IN[only].test(e.group)); if (!w) return shown;
    // Groups are ordered by their best answer, and answers by how well they fit. Within a search result, the server's order stands.
    const best = new Map<string, number>(); for (const e of shown) best.set(e.group, Math.max(best.get(e.group) ?? 0, e.rank)); const cap = only === "all" ? 7 : 60, n = new Map<string, number>();
    return shown.map((e, i) => [e, i] as const).sort(([a, i], [b, j]) => best.get(b.group)! - best.get(a.group)! || a.group.localeCompare(b.group) || b.rank - a.rank || i - j).map((x) => x[0]).filter((e) => { const k = (n.get(e.group) ?? 0) + 1; n.set(e.group, k); return k <= cap; });
  }, [w, q, only, s.data, repo, repos.data, saved.data, caps.data, refs.data, here]); // eslint-disable-line
  useEffect(() => setAt(0), [w, only]);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); }, [at]);
  const run = (e?: Entry, other = false) => { if (!e) return; if (e.group.endsWith("ommands")) try { localStorage.setItem("gtm.commands", JSON.stringify([e.label, ...recent().filter((x) => x !== e.label)].slice(0, 5))); } catch { /* optional */ } if (e.stay) return e.run(); close(); (other && e.other ? e.other[1] : e.run)(); };
  let last = ""; const cur = items[at], tabs = TABS.filter((t) => repo || ["all", "commands", "repos"].includes(t[0]));
  return (
    <dialog ref={box} role="dialog" aria-label="Search and commands" onCancel={(e) => { e.preventDefault(); if (only !== "all" || text) { setOnly("all"); setText(""); } else close(); }} onClick={(e) => e.target === box.current && close()} className="mx-auto mt-[10vh] w-[calc(100vw-24px)] max-w-2xl overflow-hidden rounded-xl border border-line bg-panel p-0 text-text shadow-(--shadow) backdrop:bg-black/50">
      <motion.div initial={still() ? false : { opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.16 }}>
        <div className="flex items-center gap-3 px-4"><Search size={17} className="shrink-0 text-dim" /><input ref={input} autoFocus role="combobox" aria-expanded aria-controls="palette" aria-activedescendant={cur ? `p-${at}` : undefined} className="w-full bg-transparent py-3.5 text-[16px] outline-none" placeholder={only === "commits" ? "Message, person, hash or branch" : only === "files" ? "Any file, also deleted ones" : only === "repos" ? "Repository" : repo ? `Search ${repo.name}, or type a command` : "Type a command"} aria-label="Search" value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { const n = items.length, jump = (d: number) => { e.preventDefault(); setAt((a) => (n ? (a + d + n) % n : 0)); }; if (e.key === "ArrowDown") jump(1); else if (e.key === "ArrowUp") jump(-1); else if (e.key === "Home" && !text) { e.preventDefault(); setAt(0); } else if (e.key === "Enter") { e.preventDefault(); run(cur, e.ctrlKey || e.metaKey); } else if (e.key === "Tab") { e.preventDefault(); const i = tabs.findIndex((t) => t[0] === only); setOnly(tabs[(i + (e.shiftKey ? -1 : 1) + tabs.length) % tabs.length][0]); } else if (e.key === "Backspace" && !text && only !== "all") setOnly("all"); }} />{s.isFetching && <Spinner />}</div>
        <div role="group" aria-label="Look in" className="flex gap-1 overflow-x-auto border-b border-line px-3 pb-2">{tabs.map(([k, l]) => <button key={k} tabIndex={-1} aria-pressed={only === k} className={`shrink-0 rounded-md px-2 py-0.5 text-[12.5px] ${only === k ? "bg-raise text-text" : "text-dim hover:text-text"}`} onClick={() => { setOnly(k); input.current?.focus(); }}>{l}</button>)}</div>
        <div ref={list} id="palette" role="listbox" aria-label="Results" className="max-h-[52vh] overflow-auto py-1">
          {items.map((e, i) => { const head = e.group !== last ? ((last = e.group), true) : false, I = e.icon; return (
            <div key={e.id}>{head && <p className="px-4 pb-0.5 pt-2.5 text-[12.5px] text-dim">{e.group}</p>}
              <button id={`p-${i}`} role="option" aria-selected={i === at} tabIndex={-1} onMouseMove={() => at !== i && setAt(i)} onClick={(ev) => run(e, ev.ctrlKey || ev.metaKey)} className={`flex w-full items-center gap-3 px-4 py-1.5 text-left ${i === at ? "bg-raise" : ""}`}><I size={15} className="shrink-0 text-dim" /><span className="min-w-0 flex-1 truncate"><Marked text={e.label} q={w} /></span>{e.note && <span className="max-w-[45%] shrink-0 truncate text-dim">{e.note}</span>}{e.keys && <kbd className="hash text-[11px] text-dim">{e.keys}</kbd>}</button></div>); })}
          {!items.length && <p className="px-5 py-4 text-dim">{s.isFetching || w !== q ? "Searching" : !w ? (only === "files" ? "Type part of a file name or path." : "Nothing saved yet.") : "Nothing found. Try part of a message, a file name or a hash."}</p>}</div>
        <p className="flex flex-wrap gap-x-4 border-t border-line px-4 py-2 text-[12px] text-dim" aria-hidden><span>↑ ↓ choose</span><span>Enter open</span>{cur?.other && <span>Ctrl Enter {cur.other[0]}</span>}<span>Tab narrows the search</span></p>
      </motion.div>
    </dialog>
  );
}
