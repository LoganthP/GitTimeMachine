/**
 * The strata view. Each folder is a layer; layers and the files in them are ordered by the commit
 * that first added them, so the oldest work lies at the bottom. Colour shows how many commits ago a
 * file was last touched. Deleted files stay behind as hollow outlines ("fossils").
 * Everything here is computed from the Git tree of one commit (see /api/repos/:id/state).
 */
import type { RepoState } from "./api";

export interface Cell { path: string; x: number; y: number; w: number; h: number; heat: number; size: number; born: number; last: number; fossil: string | null; touched: boolean }
export interface Band { name: string; y: number; h: number; files: number }
export interface Layout { cells: Cell[]; bands: Band[]; h: number; depth: number; scale: number }
export interface Sticky { h: number; depth: number; scale: number }

const HEIGHTS = [42, 34, 28, 23, 19, 15, 12, 9, 7, 5];
const GAP = 3;
const folder = (p: string, depth: number) => { const s = p.split("/"); return s.length === 1 ? "" : s.slice(0, Math.min(depth, s.length - 1)).join("/"); };

/** `since(seq)` answers how many commits before the shown one that was. */
export function layout(s: RepoState, W: number, H: number, left: number, since: (seq: number) => number, sticky?: Sticky): Layout {
  type F = { path: string; size: number; born: number; last: number; fossil: string | null };
  const all: F[] = [
    ...s.files.map(([path, size, born, last]) => ({ path, size, born, last, fossil: null })),
    ...s.fossils.map(([path, by, born, died]) => ({ path, size: 0, born, last: died, fossil: by })),
  ];
  let depth = sticky?.depth ?? 3;
  let groups = new Map<string, F[]>();
  for (; depth >= 1; depth--) {
    groups = new Map();
    for (const f of all) { const k = folder(f.path, depth); const g = groups.get(k); if (g) g.push(f); else groups.set(k, [f]); }
    if (groups.size <= 14 || depth === 1) break;
  }
  if (groups.size > 18) {
    const keep = new Set([...groups].sort((a, b) => b[1].length - a[1].length).slice(0, 17).map((g) => g[0]));
    const rest: F[] = [];
    for (const [k, v] of groups) if (!keep.has(k)) { rest.push(...v); groups.delete(k); }
    groups.set("other folders", rest);
  }
  const order = [...groups].map(([name, f]) => ({ name, born: Math.min(...f.map((x) => x.born)), files: f.sort((a, b) => a.born - b.born || (a.path < b.path ? -1 : 1)) }))
    .sort((a, b) => a.born - b.born || (a.name < b.name ? -1 : 1));

  const room = W - left;
  const natural = (f: F, h: number) => (f.fossil ? Math.max(h * 0.8, 6) : Math.max(h * 0.6, 5, Math.pow(f.size + 40, 0.36) * h * 0.125));
  /** Small repositories stretch until the longest layer nearly fills the width; crowded ones wrap instead. */
  const stretch = (h: number) => {
    const longest = Math.max(1, ...order.map((g) => g.files.reduce((a, f) => a + natural(f, h), 0) + g.files.length * GAP));
    return Math.min(3.2, Math.max(1, (room * 0.9) / longest));
  };
  const place = (h: number, scale: number): Layout => {
    const cells: Cell[] = [], bands: Band[] = [];
    const pad = h > 14 ? 12 : 7;
    let floor = H - 8;
    for (const g of order) {
      let x = 0, row = 0;
      const rows: Cell[] = [];
      for (const f of g.files) {
        const w = Math.min(room, natural(f, h) * scale);
        if (x + w > room && x > 0) { x = 0; row++; }
        rows.push({ path: f.path, x: left + x, y: row, w, h, heat: f.fossil ? 0 : Math.max(0, 1 - Math.log2(1 + since(f.last)) / 5.5), size: f.size, born: f.born, last: f.last, fossil: f.fossil, touched: since(f.last) === 0 });
        x += w + GAP;
      }
      const bh = (row + 1) * (h + GAP) - GAP;
      for (const c of rows) c.y = floor - h - c.y * (h + GAP);
      cells.push(...rows);
      bands.push({ name: g.name || "top folder", y: floor - bh, h: bh, files: g.files.filter((f) => !f.fossil).length });
      floor -= bh + pad;
    }
    return { cells, bands, h, depth, scale };
  };
  const top = (l: Layout) => Math.min(H, ...l.bands.map((b) => b.y));
  // Keep the scale of the previous commit while it still suits, so files stay where they were.
  if (sticky) {
    const l = place(sticky.h, sticky.scale), fit = stretch(sticky.h);
    if (top(l) >= 4 && top(l) < H * 0.72 && sticky.scale <= fit * 1.08 && sticky.scale >= fit * 0.55) return l;
  }
  for (const h of HEIGHTS) { const l = place(h, stretch(h)); if (top(l) >= 4) return l; }
  return place(HEIGHTS[HEIGHTS.length - 1], 1);
}

export interface Palette { bg: string; text: string; dim: string; line: string; cyan: string; old: string; red: string; indigo: string; onAccent: string }
export const palette = (): Palette => {
  const s = getComputedStyle(document.documentElement), v = (n: string) => s.getPropertyValue(n).trim();
  return { bg: v("--bg"), text: v("--text"), dim: v("--dim"), line: v("--line"), cyan: v("--cyan"), old: v("--old"), red: v("--red"), indigo: v("--indigo"), onAccent: v("--on-accent") };
};
const rgb = (h: string) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
export const mix = (a: string, b: string, t: number) => { const x = rgb(a), y = rgb(b); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(",")})`; };

/** Draws the move from one layout to the next; `t` runs from 0 to 1. */
export function draw(g: CanvasRenderingContext2D, W: number, H: number, from: Layout | null, to: Layout, t: number, p: Palette, left: number, hover?: string | null) {
  g.clearRect(0, 0, W, H);
  const was = new Map(from?.cells.map((c) => [c.path, c]));
  const oldBand = new Map(from?.bands.map((b) => [b.name, b]));
  g.textBaseline = "middle";
  const label = (c: Cell, x: number, y: number, w: number, h: number, color: string) => {
    if (h < 14 || w < 30) return;
    g.font = "400 11px 'Commit Mono', monospace";
    const n = c.path.slice(c.path.lastIndexOf("/") + 1);
    if (g.measureText(n).width < w - 8) { g.fillStyle = color; g.fillText(n, x + 5, y + h / 2 + 1); }
  };
  for (const b of to.bands) {
    const o = oldBand.get(b.name), y = o ? o.y + (b.y - o.y) * t : b.y, h = o ? o.h + (b.h - o.h) * t : b.h;
    g.globalAlpha = o ? 1 : t;
    g.fillStyle = p.line;
    g.fillRect(left, y + h + (to.h > 14 ? 5 : 3), W - left, 1);
    g.fillStyle = p.dim;
    g.font = "400 12px 'Geologica Variable', sans-serif";
    let n = b.name;
    while (g.measureText(n).width > left - 16 && n.length > 4) n = `…${n.slice(n.startsWith("…") ? 2 : 1)}`;
    if (h >= 9) { g.textAlign = "right"; g.fillText(n, left - 12, y + h - Math.min(h, to.h) / 2); g.textAlign = "left"; }
  }
  for (const c of to.cells) {
    const o = was.get(c.path);
    const x = o ? o.x + (c.x - o.x) * t : c.x, y = o ? o.y + (c.y - o.y) * t : c.y - (1 - t) * 14;
    const w = o ? o.w + (c.w - o.w) * t : c.w, h = o ? o.h + (c.h - o.h) * t : c.h;
    g.globalAlpha = o ? 1 : t;
    if (c.fossil) {
      const fresh = o && !o.fossil;
      if (fresh && t < 1) { g.globalAlpha = 1 - t; g.fillStyle = p.red; g.fillRect(x, y, w, h); g.globalAlpha = 1; }
      g.strokeStyle = c.touched ? p.red : p.dim;
      g.setLineDash([2, 2]); g.strokeRect(x + 0.5, y + 0.5, Math.max(1, w - 1), Math.max(1, h - 1)); g.setLineDash([]);
      label(c, x, y, w, h, p.dim);
    } else {
      const heat = o && !o.fossil ? o.heat + (c.heat - o.heat) * t : c.heat;
      const warm = heat * heat * 0.92 + heat * 0.08;
      g.fillStyle = mix(p.old, p.cyan, warm);
      g.fillRect(x, y, w, h);
      label(c, x, y, w, h, warm > 0.5 ? p.onAccent : p.text);
    }
    if (hover === c.path) { g.strokeStyle = p.text; g.lineWidth = 2; g.strokeRect(x, y, w, h); g.lineWidth = 1; }
  }
  g.globalAlpha = 1;
}

export const hit = (l: Layout | null, x: number, y: number) => l?.cells.find((c) => x >= c.x - 1 && x <= c.x + c.w + 1 && y >= c.y - 1 && y <= c.y + c.h + 1) ?? null;
