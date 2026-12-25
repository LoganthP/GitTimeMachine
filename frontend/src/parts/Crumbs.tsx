import { ArrowLeft } from "lucide-react";
import { short } from "../format";
import { groupOf, NAMES } from "../nav";
import { go, previous, resume, to, whole } from "../store";
import type { Repo } from "../api";
const where = (url: string, repo: Repo) => { const p = new URL(url, location.origin).pathname.split("/").filter(Boolean); return !p.length || p[0] === "repositories" ? "all repositories" : p[0] === "settings" ? "settings" : p[0] === "pair" ? "two repositories" : `${NAMES[p[2] ?? "overview"] ?? p[2]}${p[1] === repo.id ? "" : ", another repository"}`; };
export function Back({ repo }: { repo: Repo }) {
  const b = previous(); return <button className="btn quiet icon !min-h-7 !w-7" disabled={!b} aria-label={b ? `Back to ${where(b, repo)}` : "Back"} title={b ? `Back to ${where(b, repo)}` : "Nothing to go back to"} onClick={() => history.back()}><ArrowLeft size={15} /></button>;
}
/** Where you are: repository, area, view, and what is open in it. Every part leads one step up. */
export function Crumbs({ repo, view, q }: { repo: Repo; view: string; q: Record<string, string | undefined> }) {
  const g = groupOf(view), path = q.path ?? (view === "compare" || view === "commits" ? q.file : undefined), at = (q.at ?? q.sel)?.split(","), sel = at && (at.length > 1 ? `${at.length} chosen` : /^[0-9a-f]{40}$/.test(at[0]) ? short(at[0]) : whole.has(at[0]) ? at[0].slice(0, 8) : /^[bpr][0-9a-f]{10}$/.test(at[0]) ? "group" : at[0]);
  const step = (label: string, href: string, last = false) => <li key={label + href} className="flex min-w-0 items-center"><a href={href} aria-current={last ? "location" : undefined} className={`truncate hover:text-text ${last ? "text-text" : ""}`} onClick={(e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); go(href); }}>{label}</a></li>;
  const items = [step(repo.name, to(repo.id, "overview")), ...(g ? [step(g.name, resume(repo.id, g.views[0][0]))] : []), step(NAMES[view] ?? view, to(repo.id, view), !path && !sel), ...(path ? (() => { const s = path.split("/"), cut = s.length > 3 ? s.slice(-2) : s, from = s.length - cut.length, folder = view === "files" || view === "lens" || view === "analytics"; return cut.map((x, i) => step(from && !i ? `… ${x}` : x, folder ? to(repo.id, view, { ...q, path: s.slice(0, from + i + 1).join("/"), file: null }) : location.pathname + location.search, i === cut.length - 1 && !sel)); })() : []), ...(sel ? [step(sel, location.pathname + location.search, true)] : [])];
  return <nav aria-label="Breadcrumbs" className="ml-auto min-w-0 pl-4 text-dim max-lg:hidden"><ol className="flex min-w-0 items-center">{items.map((x, i) => [i > 0 && <li key={`s${i}`} aria-hidden className="shrink-0 px-1.5 opacity-50">/</li>, x])}</ol></nav>;
}
