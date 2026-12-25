import { useState } from "react";
import { qs, useGet, type Refs, type Repo } from "../api";
import { num } from "../format";
import { Download, RevPicker } from "../parts/ui";
import { go, to } from "../store";
import { dayRange, TYPES } from "./Commits";

const Item = ({ title, text, children }: { title: string; text: string; children: React.ReactNode }) => <section className="grid gap-x-8 gap-y-3 border-t border-edge py-6 md:grid-cols-[260px_1fr]"><div><h2>{title}</h2><p className="text-dim">{text}</p></div><div className="min-w-0 space-y-3">{children}</div></section>;
export function Reports({ repo }: { repo: Repo }) {
  const id = repo.id, refs = useGet<Refs>(`/repos/${id}/refs`);
  const [ref, setRef] = useState(""), [kind, setKind] = useState(""), [author, setAuthor] = useState(""), [a, setA] = useState(""), [b, setB] = useState("");
  const [from, setFrom] = useState("HEAD~1"), [until, setUntil] = useState("HEAD");
  const x = (f: string, q = "") => `/api/repos/${id}/export/${f}${q}`;
  const flt = qs({ ref, type: kind, author, ...dayRange(a, b) });
  const count = useGet<{ total: number }>(`/repos/${id}/commits${flt ? `${flt}&` : "?"}limit=1`);
  return (
    <div className="page"><h1 className="mb-6">Reports for {repo.name}</h1>
      <Item title="Whole report" text="One page with figures, activity, people, branches and signals. Opens in any browser."><Download href={x("report.html")}>HTML report</Download></Item>
      <Item title="Commit history" text="Hashes, parents, people, dates and line counts.">
        <div className="flex flex-wrap items-center gap-2">
          <select className="field max-w-44" aria-label="Branch" value={ref} onChange={(e) => setRef(e.target.value)}><option value="">All branches</option>{refs.data?.refs.map((r) => <option key={r.kind + r.name}>{r.name}</option>)}</select>
          <select className="field" aria-label="Commit type" value={kind} onChange={(e) => setKind(e.target.value)}>{TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <input className="field w-36" aria-label="Author" placeholder="Author" value={author} onChange={(e) => setAuthor(e.target.value)} />
          <label className="flex items-center gap-2 text-dim">From<input type="date" className="field" value={a} onChange={(e) => setA(e.target.value)} /></label><label className="flex items-center gap-2 text-dim">to<input type="date" className="field" value={b} onChange={(e) => setB(e.target.value)} /></label></div>
        <div className="flex flex-wrap items-center gap-2"><Download href={x("commits.csv", flt)}>CSV</Download><Download href={x("commits.json", flt)}>JSON</Download><Download href={x("commits.md", flt)}>Summary</Download><span className="text-dim">{count.data ? `${num(count.data.total)} commits` : ""}</span></div>
      </Item>
      <Item title="Comparison" text="Everything that differs between two versions."><div className="flex flex-wrap gap-2"><RevPicker repo={id} label="From" worktree value={from} set={setFrom} /><RevPicker repo={id} label="To" worktree value={until} set={setUntil} /></div><div className="flex gap-2"><Download href={x("diff.patch", qs({ a: from, b: until }))}>Patch</Download><Download href={x("diff.md", qs({ a: from, b: until }))}>File summary</Download></div></Item>
      <Item title="Branches" text="Size, age and distance from HEAD."><div className="flex gap-2"><Download href={x("branches.csv")}>CSV</Download><Download href={x("branches.md")}>Markdown</Download></div></Item>
      <Item title="Repository activity" text="Contributors, months and most changed files."><div className="flex gap-2"><Download href={x("activity.md")}>Markdown</Download><Download href={x("activity.json")}>JSON</Download></div></Item>
      <Item title="Recovery log" text="Every recovery attempt with its checksum and outcome."><div className="flex gap-2"><Download href={x("recovery.csv")}>CSV</Download><Download href={x("recovery.json")}>JSON</Download><Download href={x("recovery.md")}>Markdown</Download></div></Item>
      <Item title="As a film or a story" text="Rendered in your browser from the real history."><div className="flex flex-wrap gap-2"><button className="btn" onClick={() => go(to(id, "journey"))}>Make a journey video</button><button className="btn" onClick={() => go(to(id, "storyboard"))}>Open the storyboard</button><button className="btn" onClick={() => go(to(id, "since"))}>What changed since then</button></div></Item>
    </div>
  );
}
