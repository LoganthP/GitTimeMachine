/** Names in two columns beside something round, each joined to its place by a thin line, so that they never cover each other or the picture. */
export interface Name { x: number; y: number; text: string; ink: string; faint?: boolean; key?: string }
export interface Put { x: number; y: number; w: number; key: string }
export const shorten = (g: CanvasRenderingContext2D, s: string, w: number, end = false) => { if (g.measureText(s).width <= w) return s; let t = s; while (t.length > 3 && g.measureText(`${t}…`).width > w) t = end ? t.slice(1) : t.slice(0, -1); return end ? `…${t}` : `${t}…`; };
export function columns(g: CanvasRenderingContext2D, all: Name[], o: { cx: number; r: number; w: number; top: number; bottom: number; gap?: number; most?: number; end?: boolean; pad?: number }): Put[] {
  const gap = o.gap ?? 21, out: Put[] = [], room = Math.max(0, Math.floor((o.bottom - o.top) / gap)); g.textBaseline = "middle";
  // When one side has more names than room, the ones nearest the middle line move over.
  const side: Name[][] = [[], []]; for (const n of all) side[n.x < o.cx ? 0 : 1].push(n); const most = Math.min(o.most ?? 99, room);
  for (const s of [0, 1]) { const here = side[s], other = side[1 - s]; if (here.length > most && other.length < most) { const move = [...here].sort((a, b) => Math.abs(a.x - o.cx) - Math.abs(b.x - o.cx)).slice(0, Math.min(here.length - most, most - other.length)); for (const m of move) if (Math.abs(m.x - o.cx) < o.r * 0.4) { here.splice(here.indexOf(m), 1); other.push(m); } } }
  for (const s of [0, 1]) {
    const dir = s ? 1 : -1, mine = side[s].slice(0, most).sort((a, b) => a.y - b.y), ys = mine.map((n) => Math.max(o.top, Math.min(o.bottom, n.y))); for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + gap); let last = o.bottom; for (let i = ys.length - 1; i >= 0; i--) { ys[i] = Math.min(ys[i], last); last = ys[i] - gap; }
    mine.forEach((n, i) => { const pad = o.pad ?? 30, x = o.cx + dir * (o.r + pad), text = shorten(g, n.text, Math.max(24, (dir < 0 ? x : o.w - x) - 12), o.end), bend = o.cx + dir * (o.r + pad * 0.2); g.globalAlpha = n.faint ? 0.12 : 0.36; g.strokeStyle = n.ink; g.lineWidth = 1; g.beginPath(); g.moveTo(n.x + dir * 5, n.y); g.bezierCurveTo(n.x + (bend - n.x) * 0.6, n.y, bend - (bend - n.x) * 0.15, ys[i], x - dir * 5, ys[i]); g.stroke(); g.globalAlpha = n.faint ? 0.3 : 1; g.fillStyle = n.ink; g.textAlign = dir > 0 ? "left" : "right"; g.fillText(text, x, ys[i]); const w = g.measureText(text).width; out.push({ x: dir > 0 ? x : x - w, y: ys[i], w, key: n.key ?? n.text }); });
  }
  g.globalAlpha = 1; g.textAlign = "left"; return out;
}
