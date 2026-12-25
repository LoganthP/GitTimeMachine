import { useEffect, useRef } from "react";
import { useCanvas } from "../parts/canvas";
import type { Engine } from "./engine";
import type { Graph } from "./model";
/** The whole graph from the side, or from above where it winds round, with a mark where the camera is looking. Press it to look somewhere else. */
export function Minimap({ g, colors, engine, lit, above }: { above: boolean; g: Graph; colors: string[]; engine: () => Engine | null; lit: Uint8Array | null }) {
  const at = useRef<{ x0: number; k: number; y0: number; ky: number; h: number }>({ x0: 0, k: 1, y0: 0, ky: 1, h: 1 });
  const { ref, now } = useCanvas((c, W, H, p) => {
    if (!g.nodes.length) return; let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity]; const up = (v: { y: number; z: number }) => (above ? -v.z : v.y); for (const v of g.nodes) { x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, up(v)); y1 = Math.max(y1, up(v)); }
    let k = (W - 16) / Math.max(1, x1 - x0), ky = (H - 16) / Math.max(60, y1 - y0); if (above) { k = ky = Math.min(k, ky); x0 = (x0 + x1) / 2 - (W / 2 - 8) / k; } at.current = { x0, k, y0: (y0 + y1) / 2, ky, h: H }; const X = (x: number) => 8 + (x - x0) * k, Y = (y: number) => H / 2 - (y - (y0 + y1) / 2) * ky;
    const every = Math.max(1, Math.floor(g.nodes.length / 4000)); for (let i = 0; i < g.nodes.length; i += every) { const v = g.nodes[i]; c.globalAlpha = lit && !lit[i] ? 0.2 : 0.9; c.fillStyle = colors[i]; const r = v.kind === "commit" ? 1.3 : 2.4; c.fillRect(X(v.x) - r, Y(up(v)) - r, r * 2, r * 2); }
    const e = engine(); if (!e) return; const { target: t, position: q } = e.view, cx = Math.max(6, Math.min(W - 6, X(t.x))), cy = Math.max(6, Math.min(H - 6, Y(up(t)))), half = Math.max(5, Math.min(W / 2, e.distance * 0.45 * k)); c.globalAlpha = 1; c.strokeStyle = p.text; c.lineWidth = 1.2; c.strokeRect(Math.max(1, cx - half), Math.max(1, cy - Math.max(5, half * 0.6 * (ky / k > 3 ? 3 : 1))), Math.min(half * 2, W - 2), Math.min(H - 2, Math.max(10, half * 1.2)));
    c.beginPath(); const px = Math.max(3, Math.min(W - 3, X(q.x))), py = Math.max(3, Math.min(H - 3, Y(up(q)))); c.moveTo(px, py); c.lineTo(cx, cy); c.globalAlpha = 0.35; c.stroke(); c.globalAlpha = 1; c.fillStyle = p.cyan; c.beginPath(); c.arc(px, py, 2.6, 0, 7); c.fill();
  }, [g, colors, lit, above]);
  useEffect(() => { const e = engine(); if (!e) return; let last = 0; e.onFrame = () => { const t = performance.now(); if (t - last > 60) { last = t; now(); } }; return () => { e.onFrame = null; }; });
  return <canvas ref={ref} data-testid="minimap" role="img" aria-label="Overview of the graph" className="h-[74px] w-full cursor-pointer" onClick={(ev) => { const b = ev.currentTarget.getBoundingClientRect(), m = at.current, x = (ev.clientX - b.left - 8) / m.k + m.x0, y = (m.h / 2 - (ev.clientY - b.top)) / m.ky + m.y0, far = (v: { x: number; y: number; z: number }) => (above ? Math.hypot(v.x - x, -v.z - y) : Math.abs(v.x - x)); let i = 0; g.nodes.forEach((v, k) => { if (far(v) < far(g.nodes[i])) i = k; }); engine()?.focus(i); }} />;
}
