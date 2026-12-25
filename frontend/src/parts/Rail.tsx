import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type { Ref, Timeline } from "../api";
import { date, num, short } from "../format";
import { useCanvas } from "./canvas";

/** The whole main history as one strip along the bottom of every view. The marked commit is the moment that the view shows. */
export function Rail({ t, refs, at, pick, label }: { t: Timeline; refs: Ref[]; at: string | null; pick: (oid: string) => void; label: string }) {
  const n = t.oid.length, by = useMemo(() => new Map(t.oid.map((o, i) => [o, i])), [t]), index = at ? (by.get(at) ?? -1) : -1;
  const [hover, setHover] = useState<number | null>(null), box = useRef<HTMLDivElement>(null);
  const tags = useMemo(() => refs.filter((r) => r.kind === "tag").flatMap((r) => { const i = by.get(r.oid); return i === undefined ? [] : [i]; }), [refs, by]);
  const X = (i: number, w: number) => 8 + (n > 1 ? (i / (n - 1)) * (w - 16) : (w - 16) / 2);
  const { ref } = useCanvas((g, W, H, p) => {
    const cols = Math.min(n, Math.floor((W - 16) / 2)), per = n / cols, top = Math.log2(2 + t.adds.reduce((a, b, i) => Math.max(a, b + t.dels[i]), 0)), w = Math.max(1, Math.min(7, (W - 16) / cols - 1.2)), mid = H * 0.62;
    for (let c = 0; c < cols; c++) {
      let a = 0, d = 0, m = 0; for (let i = Math.floor(c * per); i < Math.floor((c + 1) * per); i++) { a = Math.max(a, t.adds[i]); d = Math.max(d, t.dels[i]); m |= t.merge[i]; }
      const i = Math.floor(c * per), x = X(i, W), past = index < 0 || i <= index;
      g.globalAlpha = past ? 0.9 : 0.35; g.fillStyle = m && !a ? p.violet : p.indigo; const h = Math.max(2, (Math.log2(1 + a) / top) * (mid - 4)); g.fillRect(x - w / 2, mid - h, w, h);
      g.fillStyle = p.dim; const e = (Math.log2(1 + d) / top) * (H - mid - 3); g.fillRect(x - w / 2, mid + 1, w, e);
    }
    g.globalAlpha = 1; g.fillStyle = p.amber; for (const i of tags) { const x = X(i, W); g.beginPath(); g.moveTo(x - 3.5, 0); g.lineTo(x + 3.5, 0); g.lineTo(x, 6); g.fill(); }
    if (index >= 0) { const x = X(index, W); g.fillStyle = p.cyan; g.fillRect(x - 1, 0, 2, H); g.beginPath(); g.arc(x, mid, 4, 0, 7); g.fill(); }
  }, [t, index, tags]);
  const find = (e: React.MouseEvent) => { const r = box.current!.getBoundingClientRect(); return Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left - 8) / (r.width - 16)) * (n - 1)))); };
  const show = hover ?? (index >= 0 ? index : null);
  return (
    <section aria-label="Moment" className="glass z-20 flex h-14 shrink-0 items-center gap-3 px-4" data-testid="rail">
      <p className="w-44 shrink-0 leading-tight max-md:hidden"><span className="block text-[12px] text-dim">{hover !== null ? "Go to" : label}</span>{show === null ? <span className="text-dim">Choose a moment</span> : <span className="block truncate">{date(t.time[show])} <span className="hash text-cyan">{short(t.oid[show])}</span></span>}</p>
      <button className="btn quiet icon" aria-label="Earlier moment" disabled={index === 0} onClick={() => pick(t.oid[index < 0 ? n - 1 : index - 1])}><ChevronLeft size={16} /></button>
      <div ref={box} className="relative h-9 min-w-0 flex-1" onMouseMove={(e) => setHover(find(e))} onMouseLeave={() => setHover(null)} onClick={(e) => pick(t.oid[find(e)])}>
        <canvas ref={ref} aria-hidden className="absolute inset-0 h-full w-full cursor-pointer" />
        <input type="range" className="pointer-events-none absolute inset-0 !h-full opacity-0 focus-visible:opacity-40" aria-label="Moment in history" aria-valuetext={index >= 0 ? `Commit ${index + 1} of ${n}, ${date(t.time[index])}` : "None chosen"} min={0} max={n - 1} value={Math.max(0, index)} onChange={(e) => pick(t.oid[+e.target.value])} />
        {hover !== null && <span className="pointer-events-none absolute top-0 h-full w-px bg-text/60" style={{ left: X(hover, box.current?.clientWidth ?? 0) }} />}
      </div>
      <button className="btn quiet icon" aria-label="Later moment" disabled={index < 0 || index === n - 1} onClick={() => pick(t.oid[index + 1])}><ChevronRight size={16} /></button>
      <span className="w-24 shrink-0 text-right text-[12.5px] tabular-nums text-dim max-md:hidden">{index >= 0 ? `${num(index + 1)} of ${num(n)}` : `${num(n)} commits`}</span>
    </section>
  );
}
