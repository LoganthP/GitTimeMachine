import { useQueryClient } from "@tanstack/react-query";
import { Bookmark, FolderOpen, NotebookPen, Plus, Trash2, X } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { del, post, useGet, type Repo } from "../api";
import { ago, short } from "../format";
import { basket, go, say, still, usePrefs } from "../store";
import { Problem, Skeleton } from "./ui";

export interface Place { url: string; where: string }
export interface Item { id: string; kind: "bookmark" | "investigation" | "storyboard"; name: string; updated: number; data: { url?: string; where?: string; notes?: string; places?: Place[]; picks?: { commit: string; path: string }[] } }
export const useSaved = (repo: string, on = true) => useGet<Item[]>(on ? `/repos/${repo}/saved` : null);

/** Says in words what an address shows, so that a saved place can be recognised later. */
export function describe(url: string, names: Record<string, string>) {
  const u = new URL(url, location.origin), v = u.pathname.split("/")[3] ?? "overview", q = u.searchParams, bits: string[] = [];
  const rev = (s: string) => (/^[0-9a-f]{40}$/.test(s) ? short(s) : s);
  const at = q.get("at") ?? q.get("sel"), many = at?.split(",").length ?? 0; if (at) bits.push(many > 1 ? `${many} commits chosen` : `at ${/^[0-9a-f]{10}$/.test(at) ? at.slice(0, 8) : /^[bpr][0-9a-f]{10}$/.test(at) ? "a group" : rev(at)}`);
  if (q.get("iso")) bits.push("part of the graph"); if (q.get("t")) bits.push(`replay at ${q.get("t")!.slice(0, 8)}`);
  if (q.get("from") && q.get("to")) bits.push(`${rev(q.get("from")!)} to ${rev(q.get("to")!)}`);
  if (q.get("ref") && q.get("ref") !== "*") bits.push(`on ${rev(q.get("ref")!)}`);
  const f = q.get("path") ?? q.get("file"); if (f) bits.push(f);
  for (const k of ["q", "author", "type", "since"]) if (q.get(k)) bits.push(`${k === "q" ? "message" : k}: ${q.get(k)}`);
  return `${names[v] ?? v}${bits.length ? `, ${bits.join(", ")}` : ""}`;
}

/** Saved positions, and named investigations that collect several of them with notes. */
export function Notebook({ repo, names, close }: { repo: Repo; names: Record<string, string>; close: () => void }) {
  const qc = useQueryClient(), all = useSaved(repo.id);
  const [name, setName] = useState(""), [open, setOpen] = useState<string | null>(null), [notes, setNotes] = useState(""), [busy, setBusy] = useState(false);
  usePrefs();
  const here = () => { const url = location.pathname + location.search; return { url, where: describe(url, names) }; };
  const refresh = () => qc.invalidateQueries({ queryKey: [`/repos/${repo.id}/saved`] });
  const run = async (f: () => Promise<unknown>, done: string) => { setBusy(true); try { await f(); await refresh(); say(done); } catch (e) { say((e as Error).message, true); } finally { setBusy(false); } };
  const items = all.data ?? [], cur = items.find((i) => i.id === open);
  useEffect(() => { if (cur) setNotes(cur.data.notes ?? ""); }, [cur?.id]); // eslint-disable-line
  const put = (i: Item, data: Item["data"], done: string) => run(() => post(`/repos/${repo.id}/saved`, { id: i.id, kind: i.kind, name: i.name, data: { ...i.data, ...data } }), done);
  const remove = (i: Item) => run(() => del(`/repos/${repo.id}/saved/${i.id}`), `${i.name} removed`);
  const visit = (u: string) => go(u);
  const place = (p: Place, extra?: React.ReactNode) => <div key={p.url} className="flex items-center gap-1"><button className="row-btn min-w-0 flex-1 truncate !pl-2" title={p.where} onClick={() => visit(p.url)}>{p.where}</button>{extra}</div>;
  return (
    <motion.aside initial={still() ? false : { x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 40, opacity: 0 }} transition={{ duration: 0.2 }} aria-label="Notebook" className="glass absolute inset-y-0 right-0 z-30 flex w-[360px] max-w-full flex-col shadow-(--shadow)">
      <div className="flex items-center justify-between px-4 py-3"><h2>Notebook for {repo.name}</h2><button className="btn quiet icon" aria-label="Close notebook" onClick={close}><X size={16} /></button></div>
      <div className="min-h-0 flex-1 space-y-7 overflow-auto px-4 pb-6">
        <section className="space-y-2"><p className="text-dim">You are looking at {here().where}.</p>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const h = here(); run(() => post(`/repos/${repo.id}/saved`, { kind: "bookmark", name: name.trim() || h.where.slice(0, 150), data: h }), "Place saved").then(() => setName("")); }}>
            <input className="field flex-1" aria-label="Name for this place" placeholder="Name this place (optional)" maxLength={150} value={name} onChange={(e) => setName(e.target.value)} /><button className="btn main" disabled={busy}><Bookmark size={15} />Save</button></form></section>
        {all.error ? <Problem error={all.error} retry={() => all.refetch()} /> : !all.data ? <Skeleton rows={4} /> : <>
          <section><h3 className="mb-1">Saved places</h3>{items.filter((i) => i.kind === "bookmark").map((i) => <div key={i.id} className="group flex items-center gap-1"><button className="row-btn min-w-0 flex-1 !pl-2" onClick={() => visit(i.data.url!)}><span className="block truncate">{i.name}</span><span className="block truncate text-[12.5px] text-dim">{i.name === i.data.where ? ago(i.updated) : i.data.where}</span></button><button className="btn quiet icon" aria-label={`Remove ${i.name}`} disabled={busy} onClick={() => remove(i)}><Trash2 size={14} /></button></div>)}
            {!items.some((i) => i.kind === "bookmark") && <p className="text-dim">None yet. A saved place keeps the commit, branch, file, filters, comparison and graph position.</p>}</section>
          <section><div className="mb-1 flex items-center justify-between"><h3>Investigations</h3><button className="btn quiet" disabled={busy} onClick={() => run(async () => { const r = await post<Item>(`/repos/${repo.id}/saved`, { kind: "investigation", name: `Investigation ${items.filter((i) => i.kind === "investigation").length + 1}`, data: { places: [here()], notes: "", picks: [] } }); setOpen(r.id); }, "Investigation started")}><Plus size={14} />Start one here</button></div>
            {items.filter((i) => i.kind === "investigation").map((i) => (
              <div key={i.id} className="mb-1 rounded-lg border border-edge">
                <button className="flex w-full items-center gap-2 px-3 py-2 text-left" aria-expanded={open === i.id} onClick={() => setOpen(open === i.id ? null : i.id)}><FolderOpen size={15} className="text-indigo" /><span className="min-w-0 flex-1 truncate">{i.name}</span><span className="text-[12.5px] text-dim">{i.data.places?.length ?? 0} places</span></button>
                {open === i.id && <div className="space-y-3 border-t border-edge p-3">
                  <input className="field w-full" aria-label="Investigation name" defaultValue={i.name} maxLength={150} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== i.name) run(() => post(`/repos/${repo.id}/saved`, { id: i.id, kind: i.kind, name: v, data: i.data }), "Renamed"); }} />
                  <div>{(i.data.places ?? []).map((p, k) => place(p, <button className="btn quiet icon" aria-label={`Remove place ${k + 1}`} disabled={busy} onClick={() => put(i, { places: i.data.places!.filter((_, j) => j !== k) }, "Place removed")}><X size={14} /></button>))}</div>
                  <textarea className="field w-full" rows={5} aria-label="Notes" placeholder="What are you looking for? What have you found?" maxLength={20000} value={notes} onChange={(e) => setNotes(e.target.value)} />
                  <div className="flex flex-wrap gap-2"><button className="btn main" disabled={busy || notes === (i.data.notes ?? "")} onClick={() => put(i, { notes }, "Notes saved")}><NotebookPen size={15} />Save notes</button><button className="btn" disabled={busy} onClick={() => put(i, { places: [...(i.data.places ?? []), here()].slice(-100) }, "Place added")}>Add this place</button>
                    <button className="btn" disabled={busy} title="Keeps the files on your recovery list with this investigation" onClick={() => put(i, { picks: basket.get().filter((p) => p.repo === repo.id).map(({ commit, path }) => ({ commit, path })) }, "Recovery list saved")}>Save recovery list</button>
                    {!!i.data.picks?.length && <button className="btn" onClick={() => { basket.set((b) => [...b.filter((p) => p.repo !== repo.id), ...i.data.picks!.map((p) => ({ ...p, repo: repo.id }))]); say(i.data.picks!.length === 1 ? "1 file put back on the recovery list" : `${i.data.picks!.length} files put back on the recovery list`); }}>Restore {i.data.picks.length} {i.data.picks.length === 1 ? "file" : "files"} to the list</button>}
                    <button className="btn quiet" disabled={busy} onClick={() => { if (confirm(`Delete “${i.name}” with its notes?`)) remove(i); }}><Trash2 size={14} />Delete</button></div>
                </div>}
              </div>))}
            {!items.some((i) => i.kind === "investigation") && <p className="text-dim">None yet. An investigation collects places, notes and files while you follow a question.</p>}</section></>}
      </div>
    </motion.aside>
  );
}
