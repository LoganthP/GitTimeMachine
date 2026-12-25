import { useQueryClient } from "@tanstack/react-query";
import { Film, Plus, Trash2 } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { del, post, useGet, type Refs, type Repo } from "../api";
import { date, num, plural, short } from "../format";
import { palette } from "../parts/canvas";
import { useSaved } from "../parts/Notebook";
import { Avatar, Delta, Empty, Problem, save, Skeleton } from "../parts/ui";
import { countAt, drawRings, rings, type Lives } from "../rings";
import { go, say, still, to, useRoute } from "../store";
import { Snapshot } from "./Capsules";
import { milestones } from "./Theater";

export interface Scene { oid: string; caption: string }
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
export function Storyboard({ repo: { id, name } }: { repo: Repo }) {
  const { q } = useRoute(), qc = useQueryClient(), refs = useGet<Refs>(`/repos/${id}/refs`), l = useGet<Lives>(`/repos/${id}/lives`, { staleTime: 60_000 }), L = l.data, R = useMemo(() => (L ? rings(L) : null), [L]), saved = useSaved(id);
  const boards = saved.data?.filter((s) => s.kind === "storyboard") ?? [], cur = boards.find((b) => b.id === q.board) as { id: string; name: string; data: { scenes?: Scene[] } } | undefined;
  const auto = useMemo(() => (L && refs.data ? milestones(L, new Map(refs.data.refs.filter((r) => r.kind === "tag").map((r) => [r.oid, r.name])), 9).map(([i, s]) => ({ oid: L.commits[i].oid, caption: s })) : null), [L, refs.data]);
  const [scenes, setScenes] = useState<Scene[] | null>(null), [title, setTitle] = useState(""), [add, setAdd] = useState(""), [busy, setBusy] = useState(false), [dirty, setDirty] = useState(false);
  useEffect(() => { if (q.board && !saved.data) return; setScenes(cur?.data.scenes ?? auto); setTitle(cur?.name ?? `The story of ${name}`); setDirty(false); }, [cur?.id, auto, !!saved.data]); // eslint-disable-line
  if (l.error) return <Problem error={l.error} retry={() => l.refetch()} />;
  if (!L || !R || !scenes) return <Skeleton rows={10} h={22} />;
  const at = new Map(L.commits.map((c, i) => [c.oid, i])), known = scenes.filter((s) => at.has(s.oid)).sort((a, b) => at.get(a.oid)! - at.get(b.oid)!), lost = scenes.length - known.length;
  const change = (s: Scene[]) => { setScenes(s); setDirty(true); };
  const store = async (fresh?: boolean) => { setBusy(true); try { const r = await post<{ id: string }>(`/repos/${id}/saved`, { id: fresh ? undefined : cur?.id, kind: "storyboard", name: title.trim() || "Storyboard", data: { scenes: known } }); await qc.invalidateQueries({ queryKey: [`/repos/${id}/saved`] }); setDirty(false); go(to(id, "storyboard", { board: r.id }), true); say("Storyboard saved"); } catch (e) { say((e as Error).message, true); } finally { setBusy(false); } };
  const html = () => {
    const cv = document.createElement("canvas"), g = cv.getContext("2d")!, p = palette(); cv.width = cv.height = 520;
    const cards = known.map((s) => { const i = at.get(s.oid)!, c = L.commits[i]; g.clearRect(0, 0, 520, 520); drawRings(g, R, i, 260, 260, 250, p); return `<article><img alt="" src="${cv.toDataURL("image/png")}"><time>${date(c.time)}</time><h2>${esc(s.caption || c.summary)}</h2><p>${esc(c.summary)}</p><small>${esc(c.author)}, ${c.oid.slice(0, 8)}, ${plural(countAt(R, i), "file")}, +${c.adds} −${c.dels}</small></article>`; });
    save(`${name}-story.html`, `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title><style>body{margin:0;background:${p.bg};color:${p.text};font:16px/1.5 system-ui,sans-serif;padding:6vmin}h1{font-weight:200;font-size:clamp(32px,6vw,64px);letter-spacing:-.03em}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:48px 32px}img{width:100%}time,p,small{color:${p.dim}}h2{font-weight:300;margin:.2em 0}</style><h1>${esc(title)}</h1><main>${cards.join("")}</main>`, "text/html");
  };
  return (
    <div className="page space-y-8">
      <header className="flex flex-wrap items-end gap-3"><input className="field min-w-0 flex-1 basis-80 !border-transparent !bg-transparent !px-0 !text-[30px] !font-light tracking-tight hover:!border-line" aria-label="Title of the story" maxLength={150} value={title} onChange={(e) => { setTitle(e.target.value); setDirty(true); }} />
        {boards.length > 0 && <select className="field max-w-52" aria-label="Open a storyboard" value={cur?.id ?? ""} onChange={(e) => go(to(id, "storyboard", { board: e.target.value }))}><option value="">Suggested scenes</option>{boards.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}
        <button className="btn main" disabled={busy || !known.length || (!dirty && !!cur)} onClick={() => store()}>{cur ? "Save changes" : "Save storyboard"}</button>{cur && <button className="btn quiet icon" aria-label="Delete this storyboard" disabled={busy} onClick={async () => { if (!confirm(`Delete “${cur.name}”?`)) return; try { await del(`/repos/${id}/saved/${cur.id}`); await qc.invalidateQueries({ queryKey: [`/repos/${id}/saved`] }); go(to(id, "storyboard"), true); say("Storyboard deleted"); } catch (e) { say((e as Error).message, true); } }}><Trash2 size={16} /></button>}
        <button className="btn" disabled={!known.length} onClick={html}>HTML</button><button className="btn" disabled={known.length < 2} onClick={() => { sessionStorage.setItem("gtm.scenes", JSON.stringify({ repo: id, title, scenes: known })); go(to(id, "journey", { scenes: "1" })); }}><Film size={15} />Make a film</button></header>
      <p className="max-w-[80ch] text-dim">{cur ? "Your own selection." : "Suggested from the history: first and last commit, tags, merges and the largest changes."} Edit the captions, remove scenes, or add any commit from the main line.</p>
      {lost > 0 && <p className="text-amber">{plural(lost, "scene")} cannot be shown because the commit is not on the main line of HEAD any more.</p>}
      {!known.length ? <Empty>No scenes left. Add a commit below, or go back to the suggested ones. <button className="link" onClick={() => change(auto ?? [])}>Suggest scenes</button></Empty> : <ol className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-x-8 gap-y-6" data-testid="scenes">{known.map((s, k) => { const i = at.get(s.oid)!, c = L.commits[i], prev = k ? countAt(R, at.get(known[k - 1].oid)!) : 0, n = countAt(R, i), ev = L.events[i]; return (
        <motion.li key={s.oid} layout={!still()} initial={still() ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.26, delay: Math.min(k, 10) * 0.05 }} className="group relative">
          <button className="well block w-full rounded-2xl p-3" aria-label={`Travel to ${c.summary}`} onClick={() => go(to(id, "theater", { at: s.oid }))}><Snapshot R={R} pos={i} className="aspect-square w-full" /></button>
          <button className="btn quiet icon absolute right-2 top-2 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 max-md:opacity-100" aria-label={`Remove scene ${k + 1}`} onClick={() => change(known.filter((x) => x !== s))}><Trash2 size={15} /></button>
          <p className="mt-3 text-dim">{date(c.time)}</p><input className="field w-full !border-transparent !bg-transparent !px-0 !text-[17px] hover:!border-line" aria-label={`Caption of scene ${k + 1}`} maxLength={120} value={s.caption} onChange={(e) => change(known.map((x) => (x === s ? { ...x, caption: e.target.value } : x)))} />
          <p className="truncate" title={c.summary}>{c.summary}</p><p className="flex flex-wrap items-center gap-x-3 text-dim"><span className="flex items-center"><Avatar name={c.author} />{c.author}</span><Delta a={c.adds} d={c.dels} /></p><p className="text-dim">{num(n)} files{k > 0 && n !== prev && `, ${n > prev ? `${n - prev} more` : `${prev - n} fewer`} than before`}{ev.length > 0 && `. ${plural(ev.length, "file")} changed here`}</p></motion.li>); })}</ol>}
      <form className="flex max-w-xl flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (add && !known.some((s) => s.oid === add)) change([...known, { oid: add, caption: "" }]); setAdd(""); }}><select className="field min-w-0 flex-1" aria-label="Commit to add" value={add} onChange={(e) => setAdd(e.target.value)}><option value="">Choose a commit to add</option>{[...L.commits].reverse().slice(0, 1500).map((c) => <option key={c.oid} value={c.oid}>{`${date(c.time)}  ${short(c.oid)}  ${c.summary.slice(0, 80)}`}</option>)}</select><button className="btn" disabled={!add}><Plus size={15} />Add scene</button></form>
    </div>
  );
}
