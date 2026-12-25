import { useState } from "react";
import { useGet, type RepoState } from "../api";
import { Spinner, useDebounced, useOutside } from "./ui";
/** Finds a file or folder in the tree of a commit, or a deleted path that this commit's history knows. */
export function PathPicker({ repo, at, value, set }: { repo: string; at: string; value: string; set: (p: string) => void }) {
  const [text, setText] = useState(value), [open, setOpen] = useState(false), q = useDebounced(text.trim().toLowerCase(), 140), ref = useOutside(() => setOpen(false));
  const s = useGet<RepoState>(open ? `/repos/${repo}/state?commit=${encodeURIComponent(at)}` : null, { staleTime: 60_000 });
  const files = s.data?.files.map((f) => f[0]) ?? [], dirs = [...new Set(files.flatMap((f) => { const p = f.split("/").slice(0, -1); return p.map((_, i) => p.slice(0, i + 1).join("/")); }))].sort();
  const pick = (p: string) => { setText(p); setOpen(false); set(p); }, has = (p: string) => p.toLowerCase().includes(q);
  const row = (p: string, kind: string) => <button type="button" key={kind + p} className="row-btn flex gap-3" onClick={() => pick(p)}><span className="hash min-w-0 flex-1 truncate">{p}</span><span className="text-dim">{kind}</span></button>;
  return <div ref={ref} className="relative min-w-0 flex-1"><form onSubmit={(e) => { e.preventDefault(); pick(text.trim().replace(/^\/+|\/+$/g, "")); }}><input className="field hash w-full" aria-label="File or folder" placeholder="File or folder, for example src/main.rs" value={text} onFocus={() => setOpen(true)} onChange={(e) => { setText(e.target.value); setOpen(true); }} /></form>
    {open && <div className="panel absolute inset-x-0 top-9 z-30 max-h-80 overflow-auto py-1 shadow-(--shadow)">{s.isFetching && !s.data ? <div className="p-3"><Spinner /></div> : <>{q === "" && row("", "whole repository")}{dirs.filter(has).slice(0, 8).map((p) => row(p, "folder"))}{files.filter(has).slice(0, 12).map((p) => row(p, "file"))}{q && s.data?.fossils.filter((f) => has(f[0])).slice(0, 6).map((f) => row(f[0], "deleted"))}</>}</div>}</div>;
}
