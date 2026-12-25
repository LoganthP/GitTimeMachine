import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp, Columns2, Copy, Rows2, UnfoldVertical } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { rawUrl, type FileDiff, type Line } from "../api";
import { bytes, plural } from "../format";
import { copy, setPref, still, useKeys, usePrefs } from "../store";
import { highlight } from "./highlight";
import { Download, Empty } from "./ui";

type Side = { n: number; html: string; text: string; kind: " " | "+" | "-" } | null;
export type Row = { t: "line"; a: Side; b: Side; change: boolean; start?: boolean } | { t: "fold"; id: number; count: number } | { t: "note"; text: string };
const KEEP = 4;

/** Pairs removed with added lines, and folds long unchanged stretches. */
export function buildRows(lines: Line[], split: boolean, open: Set<number> | "all", ha: string[], hb: string[]): Row[] {
  const rows: Row[] = [];
  const side = (l: Line, old: boolean): Side => ({ n: (old ? l[1] : l[2])!, text: l[3], kind: l[0] as " ", html: (old ? ha[l[1]! - 1] : hb[l[2]! - 1]) ?? "" });
  let i = 0;
  while (i < lines.length) {
    const k = lines[i][0];
    if (k === "@") { rows.push({ t: "note", text: lines[i][3] }); i++; continue; }
    let j = i;
    if (k === " ") {
      while (j < lines.length && lines[j][0] === " ") j++;
      const n = j - i, head = i === 0 ? 0 : KEEP, tail = j === lines.length ? 0 : KEEP;
      const fold = open !== "all" && !open.has(i) && n > head + tail + 3 && !(i === 0 && j === lines.length);
      for (let x = i; x < j; x++) {
        if (fold && x === i + head) { rows.push({ t: "fold", id: i, count: n - head - tail }); x = j - tail - 1; continue; }
        rows.push({ t: "line", a: side(lines[x], true), b: side(lines[x], false), change: false });
      }
    } else {
      const del: Line[] = [], add: Line[] = [];
      while (j < lines.length && (lines[j][0] === "+" || lines[j][0] === "-")) (lines[j][0] === "-" ? del : add).push(lines[j++]);
      const at = rows.length;
      if (split) for (let x = 0; x < Math.max(del.length, add.length); x++) rows.push({ t: "line", a: del[x] ? side(del[x], true) : null, b: add[x] ? side(add[x], false) : null, change: true });
      else { for (const l of del) rows.push({ t: "line", a: side(l, true), b: null, change: true }); for (const l of add) rows.push({ t: "line", a: null, b: side(l, false), change: true }); }
      const f = rows[at];
      if (f?.t === "line") f.start = true;
    }
    i = j;
  }
  return rows;
}
/** Lines rewritten in place, as opposed to purely added or removed. */
export function modified(lines: Line[]) {
  let m = 0, a = 0, d = 0;
  const end = () => { m += Math.min(a, d); a = d = 0; };
  for (const l of lines) if (l[0] === "+") a++; else if (l[0] === "-") d++; else end();
  end();
  return m;
}

const tint = (s: Side) => (s?.kind === "+" ? "var(--add)" : s?.kind === "-" ? "var(--del)" : undefined);

export const Diff = memo(function Diff({ d, repo, from, to, reveal }: { d: FileDiff; repo: string; from?: string | null; to?: string | null; reveal?: boolean }) {
  const { diff } = usePrefs();
  const box = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(true);
  useEffect(() => { const o = new ResizeObserver(([e]) => setWide(e.contentRect.width > 620)); if (box.current) o.observe(box.current); return () => o.disconnect(); }, []);
  const split = diff === "split" && wide && !!d.old && !!d.new; // an added or deleted file has nothing to stand beside it
  const [open, setOpen] = useState<Set<number> | "all">(new Set());
  const [sel, setSel] = useState<[number, number] | null>(null);
  useEffect(() => { setOpen(new Set()); setSel(null); }, [d]);
  const [ha, hb] = useMemo(() => {
    // Highlight whole files so that comments and strings spanning lines are coloured correctly.
    const a: string[] = [], b: string[] = [];
    for (const l of d.lines) { if (l[1] !== null) a[l[1] - 1] = l[3]; if (l[2] !== null) b[l[2] - 1] = l[3]; }
    return [highlight(Array.from(a, (x) => x ?? "").join("\n"), d.old?.path ?? d.new?.path ?? ""), highlight(Array.from(b, (x) => x ?? "").join("\n"), d.new?.path ?? d.old?.path ?? "")];
  }, [d]);
  const rows = useMemo(() => buildRows(d.lines, split, open, ha, hb), [d, split, open, ha, hb]);
  const starts = useMemo(() => rows.flatMap((r, i) => (r.t === "line" && r.start ? [i] : [])), [rows]);
  const cur = useRef(-1);
  const v = useVirtualizer({ count: rows.length, getScrollElement: () => box.current, estimateSize: () => 20, overscan: 20 });
  const jump = (n: 1 | -1) => {
    if (!starts.length) return;
    cur.current = Math.max(0, Math.min(starts.length - 1, cur.current + n));
    v.scrollToIndex(starts[cur.current], { align: "center" });
    setSel([starts[cur.current], starts[cur.current]]);
  };
  useEffect(() => { cur.current = -1; box.current?.scrollTo(0, 0); if (starts[0] > 15) v.scrollToIndex(starts[0], { align: "center" }); }, [d]); // eslint-disable-line
  useKeys({ n: () => jump(1), p: () => jump(-1) });
  const choose = (i: number, extend: boolean) => setSel((s) => (extend && s ? [s[0], i] : s && s[0] === i && s[1] === i ? null : [i, i]));
  const inSel = (i: number) => !!sel && i >= Math.min(...sel) && i <= Math.max(...sel);
  const copyLines = () => {
    if (!sel) return;
    const t = rows.slice(Math.min(...sel), Math.max(...sel) + 1).flatMap((r) => (r.t === "line" ? [(r.b ?? r.a)!.text] : []));
    copy(t.join("\n"), `${plural(t.length, "line")} copied`);
  };
  const m = useMemo(() => modified(d.lines), [d]);
  const cell = (s: Side, i: number, half: boolean) => (
    <div className={`flex min-w-0 ${half ? "w-1/2" : "flex-1"}`} style={{ background: tint(s) }}>
      {s ? <button className="w-12 shrink-0 select-none pr-2 text-right text-dim hover:text-text" tabIndex={-1} aria-label={`Select line ${s.n}`} onClick={(e) => choose(i, e.shiftKey)}>{s.n}</button> : <span className="w-12 shrink-0" />}
      <span className="w-4 shrink-0 select-none" aria-hidden>{s && s.kind !== " " ? (s.kind === "+" ? "+" : "−") : ""}</span>
      {s && <span className="min-w-0 flex-1 whitespace-pre-wrap pr-3 [overflow-wrap:anywhere]" dangerouslySetInnerHTML={{ __html: s.html || " " }} />}
    </div>
  );
  const img = (side: "old" | "new", rev?: string | null) => { const b = d[side]; return b?.image && rev && rev !== "WORKTREE" ? <figure className="space-y-2"><img src={rawUrl(repo, rev, b.path, true)} alt={side === "old" ? "Before" : "After"} className="max-h-80 rounded border border-line" /><figcaption className="text-dim">{side === "old" ? "Before" : "After"}, {bytes(b.size ?? 0)}</figcaption></figure> : null; };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-1.5">
        {d.identical ? <span className="mr-auto">Both versions are identical</span> : d.binary ? <span className="mr-auto text-dim">Binary file</span> : <span className="mr-auto text-dim"><span className="text-cyan">{plural(m, "line")} modified</span>, <span className="text-green">{d.adds - m} added</span>, <span className="text-red">{d.dels - m} removed</span></span>}
        {!d.binary && <>
          {sel && <button className="btn quiet" onClick={copyLines}><Copy size={14} />Copy selected lines</button>}
          <button className="btn quiet icon" aria-label="Previous change" title="Previous change (P)" disabled={!starts.length} onClick={() => jump(-1)}><ArrowUp size={15} /></button>
          <button className="btn quiet icon" aria-label="Next change" title="Next change (N)" disabled={!starts.length} onClick={() => jump(1)}><ArrowDown size={15} /></button>
          <button className="btn quiet icon" aria-label="Show all unchanged lines" title="Show all unchanged lines" aria-pressed={open === "all"} onClick={() => setOpen(open === "all" ? new Set() : "all")}><UnfoldVertical size={15} /></button>
          <button className="btn quiet icon" aria-label={diff === "split" ? "Show as one column" : "Show side by side"} title={diff === "split" ? "Show as one column" : "Show side by side"} onClick={() => setPref("diff", diff === "split" ? "unified" : "split")}>{diff === "split" ? <Rows2 size={15} /> : <Columns2 size={15} />}</button>
        </>}
        {d.old && from && from !== "WORKTREE" && <Download href={rawUrl(repo, from, d.old.path)}>Before</Download>}
        {d.new && to && to !== "WORKTREE" && <Download href={rawUrl(repo, to, d.new.path)}>After</Download>}
      </div>
      {starts.length>1&&<div className="relative mx-3 my-1 h-4 shrink-0 rounded bg-raise" aria-label="Change locations" role="group">
        {starts.slice(0,300).map((row,i)=><button key={row} className="absolute inset-y-0 w-2 rounded-sm bg-indigo hover:bg-cyan" style={{left:"calc("+row/rows.length*100+"% - 3px)"}} title={"Jump to change "+(i+1)} onClick={()=>{cur.current=i-1;jump(1)}}/>)}
      </div>}
      {(d.old?.lfs || d.new?.lfs) && <p className="border-b border-line px-3 py-2 text-amber">Git LFS pointer. The large file is stored outside Git, so only the pointer text can be compared.</p>}
      {!d.complete && !d.binary && <p className="border-b border-line px-3 py-2 text-amber">This file is over 2 MB. Only the lines around each change are shown.</p>}
      <div ref={box} className="min-h-0 flex-1 overflow-auto" tabIndex={0} aria-label="Comparison">
        {d.binary ? <div className="flex flex-wrap gap-6 p-4">{img("old", from)}{img("new", to)}{!d.old?.image && !d.new?.image && <Empty>This file is binary, so its lines cannot be compared. {d.old?.size !== undefined && `Before: ${bytes(d.old.size)}. `}{d.new?.size !== undefined && `After: ${bytes(d.new.size)}.`}</Empty>}</div>
          : !rows.length ? <Empty>There is no text to show. The file is empty.</Empty>
          : <div className="code relative" style={{ height: v.getTotalSize() }}>
            {v.getVirtualItems().map((it) => {
              const r = rows[it.index];
              return (
                <div key={it.key} data-index={it.index} ref={v.measureElement} className="absolute inset-x-0 top-0" style={{ transform: `translateY(${it.start}px)` }}>
                  {r.t === "fold" ? <button className="w-full bg-raise py-0.5 text-center text-dim hover:text-cyan" onClick={() => setOpen((o) => (o === "all" ? o : new Set(o).add(r.id)))}>Show {plural(r.count, "unchanged line")}</button>
                    : r.t === "note" ? <div className="bg-raise px-3 text-dim">{r.text}</div>
                    : <div className="flex" data-change={r.change || undefined} style={{ boxShadow: inSel(it.index) ? "inset 3px 0 0 var(--cyan)" : undefined, background: inSel(it.index) ? "color-mix(in srgb, var(--cyan) 9%, transparent)" : undefined, animation: reveal && r.change && !still() && it.index < 80 ? "reveal .24s ease-out backwards" : undefined, animationDelay: `${Math.min(it.index, 20) * 9}ms` }}>
                      {split ? <>{cell(r.a, it.index, true)}{cell(r.b, it.index, true)}</> : cell(r.b ?? r.a, it.index, false)}
                    </div>}
                </div>
              );
            })}
          </div>}
      </div>
    </div>
  );
});
