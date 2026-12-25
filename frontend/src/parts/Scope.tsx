import { useEffect, useMemo, useRef } from "react";
import type { Ref, Timeline } from "../api";
import { date } from "../format";
import { useCanvas } from "./canvas";

/** Distance from the lens for a commit `d` steps away. Steps are wide in the middle and close up towards the edges, so the whole history always fits. */
export function lens(n: number, half: number, step: number) {
  const D = Math.max(1, n - 1);
  if (D * step <= half) return (d: number) => d * step;
  const spread = (k: number) => half / (k * Math.log(1 + D / k));
  let lo = 1e-4, hi = 1e6;
  for (let i = 0; i < 60; i++) { const m = Math.sqrt(lo * hi); if (spread(m) > step) lo = m; else hi = m; }
  const k = lo, a = half / Math.log(1 + D / k);
  return (d: number) => Math.sign(d) * a * Math.log(1 + Math.abs(d) / k);
}
const fit = (g: CanvasRenderingContext2D, s: string, w: number) => { if (g.measureText(s).width <= w) return s; let n = s.length; while (n > 1 && g.measureText(`${s.slice(0, n)}…`).width > w) n = Math.floor(n * 0.9); return `${s.slice(0, n).trimEnd()}…`; };

export interface Mark { oid: string; name: string }
/** The Chronoscope: the full history with a magnifying lens at the selected commit. */
export function Scope({ t, pos, index, at, pick, refs, marks, titles }: { t: Timeline; pos: Map<number, number>; index: number; at: { current: number }; pick: (i: number) => void; refs: Ref[]; marks: Mark[]; titles: Map<number, string> }) {
  const n = t.seq.length, drag = useRef<{ x: number; from: number; moved: boolean } | null>(null), wheel = useRef(0);
  const names = useMemo(() => { const by = new Map(t.oid.map((o, i) => [o, i])), m = new Map<number, Ref[]>(); for (const r of refs) { const i = by.get(r.oid); if (i !== undefined) m.set(i, [...(m.get(i) ?? []), r]); } return m; }, [t, refs]);
  const kept = useMemo(() => { const by = new Map(t.oid.map((o, i) => [o, i])); return new Map(marks.flatMap((m) => { const i = by.get(m.oid); return i === undefined ? [] : [[i, m.name] as const]; })); }, [t, marks]);
  const geo = useRef<{ x: (i: number) => number; step: number }>({ x: () => 0, step: 1 });
  const { ref, now } = useCanvas((g, W, H, p) => {
    const f = at.current, step = Math.min(150, Math.max(64, W / 9)), C = 30 + (W - 60) * (n > 1 ? 0.14 + 0.72 * (f / (n - 1)) : 0.5), A = lens(f + 1, C - 26, step), B = lens(n - f, W - C - 26, step), X = (i: number) => C + (i < f ? A(i - f) : B(i - f));
    geo.current = { x: X, step };
    const axis = H * 0.5, lane = Math.min(17, H * 0.075), Y = (i: number) => axis - Math.min(t.lane[i], 6) * lane;
    // The lens itself: a lit band with graduations that open up in the middle.
    const band = g.createLinearGradient(C - step * 1.7, 0, C + step * 1.7, 0);
    for (const [s, a] of [[0, "00"], [0.5, "24"], [1, "00"]] as const) band.addColorStop(s, `${p.indigo}${a}`);
    g.fillStyle = band; g.fillRect(C - step * 1.7, 0, step * 3.4, H);
    let lo = 0, hi = n - 1;
    while (lo < n - 1 && X(lo + 1) < 4) lo++;
    while (hi > 0 && X(hi - 1) > W - 4) hi--;
    g.strokeStyle = p.line; g.lineWidth = 1; g.beginPath();
    for (let i = lo; i <= hi; i++) { const x = X(i); if (i > lo && x - X(i - 1) < 3) continue; g.moveTo(x, H - 22); g.lineTo(x, H - 17); } g.stroke();
    // Parent lines.
    const lit: [number, number][] = [];
    const link = (a: number, b: number) => {
      const x1 = X(a), x2 = X(b), y1 = Y(a), y2 = Y(b), bend = Math.min(step * 0.8, (x2 - x1) * 0.9);
      g.beginPath(); g.moveTo(x1, y1);
      if (y1 === y2) g.lineTo(x2, y2);
      else if (y2 < y1) { g.bezierCurveTo(x1 + bend / 2, y1, x1 + bend / 2, y2, x1 + bend, y2); g.lineTo(x2, y2); }
      else { g.lineTo(x2 - bend, y1); g.bezierCurveTo(x2 - bend / 2, y1, x2 - bend / 2, y2, x2, y2); }
      g.stroke();
    };
    for (let i = lo; i < n && i <= hi + 600; i++) for (const q of t.parents[i]) {
      const j = pos.get(q); if (j === undefined || j > hi) continue;
      if (i === index || j === index) { lit.push([j, i]); continue; }
      g.strokeStyle = i <= f + 0.01 ? p.indigo : p.line; g.globalAlpha = i <= f + 0.01 ? 0.55 : 1; g.lineWidth = 1.5; link(j, i);
    }
    g.globalAlpha = 1; g.lineWidth = 2.5; g.strokeStyle = p.cyan; for (const [a, b] of lit) link(a, b);
    // Lines added and removed, below the axis.
    const top = Math.log2(2 + t.adds.reduce((a, b) => Math.max(a, b), 0)), base = H - 24, room = base - axis - 40;
    for (let i = lo; i <= hi; i++) {
      const x = X(i), w = Math.max(1, Math.min(15, (i < n - 1 ? X(i + 1) - x : x - X(i - 1)) * 0.3 || 6)), a = (Math.log2(1 + t.adds[i]) / top) * room * 0.62, d = (Math.log2(1 + t.dels[i]) / top) * room * 0.62, y = base - room * 0.36;
      g.globalAlpha = i <= f + 0.01 ? 0.95 : 0.3; g.fillStyle = p.green; g.fillRect(x - w / 2, y - a, w, a); g.fillStyle = p.red; g.fillRect(x - w / 2, y + 1, w, Math.min(d, room * 0.36));
    }
    g.globalAlpha = 1;
    // Commits.
    for (let i = lo; i <= hi; i++) {
      const x = X(i), near = Math.max(0, 1 - Math.abs(i - f) / 3), r = 2 + near * 4.5, past = i <= f + 0.01;
      g.beginPath();
      if (t.merge[i]) { g.arc(x, Y(i), r + 1.2, 0, 7); g.fillStyle = p.deep; g.fill(); g.strokeStyle = p.violet; g.lineWidth = 1.8; g.stroke(); }
      else { g.arc(x, Y(i), r, 0, 7); g.fillStyle = past ? (near > 0.95 ? p.cyan : p.text) : p.dim; g.fill(); }
    }
    // Names of commits under the lens, alternating so that neighbours do not collide.
    g.textAlign = "center"; g.textBaseline = "alphabetic";
    for (let i = Math.max(lo, Math.ceil(f - 3)); i <= Math.min(hi, f + 3); i++) {
      const s = titles.get(i), x = X(i), wide = Math.min(step * 1.3, X(Math.min(n - 1, i + 1)) - X(Math.max(0, i - 1)) - 14);
      // The chosen commit is named in the headline above.
      if (!s || wide < 40 || Math.abs(i - f) < 0.5) continue;
      g.globalAlpha = Math.max(0, 1 - Math.abs(i - f) * 0.16); g.font = "400 11.5px 'Geologica Variable', sans-serif"; g.fillStyle = p.dim;
      g.fillText(fit(g, s, wide), x, axis + 22 + (i % 2) * 13);
    }
    g.globalAlpha = 1;
    // Tags and checkpoints fly above, branch tips as small labels.
    g.font = "500 11px 'Geologica Variable', sans-serif"; g.textAlign = "left";
    const end = [-99, -99];
    for (const [i, rs] of [...names].sort((a, b) => a[0] - b[0])) {
      const x = X(i), tag = rs.find((r) => r.kind === "tag"), r = tag ?? rs.find((r) => r.kind === "branch") ?? rs[0];
      if (x < 6 || x > W - 6) continue;
      const w = Math.min(120, g.measureText(r.name).width) + 10, row = x >= end[0] ? 0 : x >= end[1] ? 1 : -1, y = 8 + Math.max(0, row) * 16;
      g.strokeStyle = tag ? p.amber : p.indigo; g.lineWidth = 1; g.globalAlpha = row < 0 ? 0.4 : 0.7; g.beginPath(); g.moveTo(x, row < 0 ? Y(i) - 15 : y + 14); g.lineTo(x, Y(i) - 9); g.stroke(); g.globalAlpha = 1;
      if (row < 0 || x + w > W) continue;
      g.fillStyle = p.deep; g.fillRect(x, y, w, 15); g.fillStyle = tag ? p.amber : p.indigo; g.fillRect(x, y, 2, 15); g.fillText(fit(g, r.name, 120), x + 6, y + 11.5); end[row] = x + w + 4;
    }
    for (const [i] of kept) { const x = X(i), y = Y(i) - 17; g.fillStyle = p.cyan; g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 5, y); g.lineTo(x, y + 6); g.lineTo(x - 5, y); g.fill(); }
    // Dates.
    g.fillStyle = p.dim; g.font = "400 11px 'Geologica Variable', sans-serif"; g.textAlign = "center"; let edge = -99;
    let prev = "";
    for (let i = lo; i <= hi; i++) { const d = date(t.time[i]), w = g.measureText(d).width, x = Math.max(w / 2 + 4, Math.min(W - w / 2 - 4, X(i))); if (d === prev) continue; prev = d; if (x - w / 2 < edge) continue; g.fillText(d, x, H - 4); edge = x + w / 2 + 16; }
    const g2 = g.createLinearGradient(0, 0, 0, H); g2.addColorStop(0, `${p.cyan}00`); g2.addColorStop(0.4, p.cyan); g2.addColorStop(1, `${p.cyan}66`);
    g.fillStyle = g2; g.fillRect(C - 0.75, 0, 1.5, Y(index) - 9); g.fillRect(C - 0.75, axis + 10, 1.5, H - axis - 32);
    g.textAlign = "left";
  }, [t, index, names, kept, titles]);
  useEffect(() => { let raf = 0, last = NaN; const f = () => { raf = requestAnimationFrame(f); if (at.current !== last) { last = at.current; now(); } }; f(); return () => cancelAnimationFrame(raf); }, [now, at]);
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const f = (e: WheelEvent) => { const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY; e.preventDefault(); wheel.current += d; if (Math.abs(wheel.current) > 40) { pick(Math.max(0, Math.min(n - 1, index + Math.sign(wheel.current)))); wheel.current = 0; } };
    cv.addEventListener("wheel", f, { passive: false }); return () => cv.removeEventListener("wheel", f);
  });
  const nearest = (x: number) => { const X = geo.current.x; let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (X(m) < x) lo = m; else hi = m; } return Math.abs(X(lo) - x) < Math.abs(X(hi) - x) ? lo : hi; };
  return <canvas ref={ref} data-testid="scope" data-index={index} className="block h-full w-full cursor-grab touch-pan-y select-none active:cursor-grabbing" role="img" aria-label="The history as a line of commits, magnified at the selected one. Use the slider or the arrow keys to move with the keyboard."
    onPointerDown={(e) => { drag.current = { x: e.clientX, from: index, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); }}
    onPointerMove={(e) => { const d = drag.current; if (!d) return; const n2 = Math.round(d.from - (e.clientX - d.x) / (geo.current.step * 0.55)); if (Math.abs(e.clientX - d.x) > 5) d.moved = true; if (d.moved) pick(Math.max(0, Math.min(n - 1, n2))); }}
    onPointerUp={(e) => { const d = drag.current; drag.current = null; if (d && !d.moved) pick(nearest(e.clientX - e.currentTarget.getBoundingClientRect().left)); }} />;
}
