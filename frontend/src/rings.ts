/**
 * Growth rings. Every file gets one fixed place for the whole history: its distance from the centre is
 * the order in which files first appeared, its direction is its folder. A repository therefore grows
 * outwards like a tree, and nothing moves while time passes. Files light up when they change and cool
 * down with age. Built only from /api/repos/:id/lives, which lists the exact changes between commits.
 */
import type { Commit } from "./api";
import { mix } from "./strata";

export interface Lives { commits: Commit[]; events: [path: number, status: string, adds: number, dels: number][][]; paths: [path: string, born: number, died: number, from: number][] }
export interface Seed { x: number; y: number; r: number; dir: number; path: string; born: number; died: number; from: number; touch: number[] }
export interface Sector { name: string; a: number; b: number; files: number }
export interface Rings { seeds: Seed[]; sectors: Sector[]; bands: { pos: number; r: number }[]; n: number }

const GOLD = 0.6180339887498949;
const folder = (p: string, deep: string | null) => { const s = p.split("/"); if (s.length === 1) return ""; return s[0] === deep && s.length > 2 ? `${s[0]}/${s[1]}` : s[0]; };

export function rings(l: Lives): Rings {
  // One dominant folder (often src) is split one level further, so that directions stay meaningful.
  const top = new Map<string, number>();
  for (const [p] of l.paths) { const k = folder(p, null); top.set(k, (top.get(k) ?? 0) + 1); }
  const big = [...top].sort((a, b) => b[1] - a[1])[0];
  const deep = big && big[0] && big[1] > l.paths.length * 0.45 ? big[0] : null;
  const groups = new Map<string, number[]>();
  l.paths.forEach(([p], i) => { const k = folder(p, deep); const g = groups.get(k); if (g) g.push(i); else groups.set(k, [i]); });
  let order = [...groups].sort((a, b) => l.paths[a[1][0]][1] - l.paths[b[1][0]][1] || (a[0] < b[0] ? -1 : 1));
  if (order.length > 20) {
    const keep = new Set([...order].sort((a, b) => b[1].length - a[1].length).slice(0, 19).map((g) => g[0]));
    const rest = order.filter((g) => !keep.has(g[0])).flatMap((g) => g[1]);
    order = [...order.filter((g) => keep.has(g[0])), ["other folders", rest]];
  }
  const weight = order.map((g) => Math.pow(g[1].length, 0.62) + 0.8), sum = weight.reduce((a, b) => a + b, 0);
  const rank = l.paths.map((_, i) => i).sort((a, b) => l.paths[a][1] - l.paths[b][1] || (l.paths[a][0] < l.paths[b][0] ? -1 : 1));
  const total = Math.max(1, l.paths.length), hole = 0.05;
  const seeds: Seed[] = l.paths.map(([path, born, died, from]) => ({ path, born, died, from, x: 0, y: 0, r: 0, dir: 0, touch: [] }));
  l.events.forEach((ev, pos) => ev.forEach(([i]) => seeds[i].touch.push(pos)));
  let at = -Math.PI / 2;
  const sectors: Sector[] = [];
  order.forEach(([name, list], d) => {
    const w = (weight[d] / sum) * Math.PI * 2, pad = Math.min(0.05, w * 0.12);
    sectors.push({ name: name || "top folder", a: at, b: at + w, files: list.length });
    const mine = new Set(list);
    // Within a sector, files spread by birth so that the disc fills evenly: one annulus per generation.
    rank.filter((i) => mine.has(i)).forEach((i, k) => {
      const t = Math.sqrt(hole + (1 - hole) * ((k + 0.5) / list.length)), a = at + pad + ((k * GOLD + d * 0.37) % 1) * (w - 2 * pad);
      Object.assign(seeds[i], { x: Math.cos(a) * t, y: Math.sin(a) * t, r: t, dir: d });
    });
    at += w;
  });
  // Faint rings where the repository visibly grew.
  const born = new Map<number, number>();
  for (const s of seeds) born.set(s.born, (born.get(s.born) ?? 0) + 1);
  const bands: Rings["bands"] = [];
  let seen = 0;
  for (const [pos, n] of [...born].sort((a, b) => a[0] - b[0])) { seen += n; if (n >= Math.max(3, total * 0.03)) bands.push({ pos, r: Math.sqrt(hole + (1 - hole) * (seen / total)) }); }
  return { seeds, sectors, bands: bands.slice(0, 24), n: l.commits.length };
}

const lastTouch = (t: number[], pos: number) => { let lo = 0, hi = t.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (t[m] <= pos) { r = t[m]; lo = m + 1; } else hi = m - 1; } return r; };
/** Alive at a main-line position. This is exactly the set of files in that commit's tree. */
export const alive = (s: Seed, pos: number) => s.born <= pos && (s.died < 0 || s.died > pos);
export const countAt = (r: Rings, pos: number) => r.seeds.reduce((n, s) => n + (alive(s, pos) ? 1 : 0), 0);

export interface Ink { bg: string; text: string; dim: string; line: string; cyan: string; indigo: string; old: string; red: string; green: string; violet: string }
/** `t` may lie between two commits; the fraction drives the entrance of the later one. */
export function drawRings(g: CanvasRenderingContext2D, R: Rings, t: number, cx: number, cy: number, radius: number, p: Ink, o: { labels?: boolean; hover?: string | null; font?: number } = {}) {
  const pos = Math.floor(t + 1e-6), f = t - pos, n = R.seeds.length;
  const dot = Math.max(1.1, Math.min(9, (radius / Math.sqrt(n)) * 0.62));
  g.save(); g.translate(cx, cy);
  g.lineWidth = 1;
  for (const b of R.bands) { if (b.pos > pos) continue; g.strokeStyle = p.line; g.globalAlpha = 0.75; g.beginPath(); g.arc(0, 0, b.r * radius, 0, 7); g.stroke(); }
  g.globalAlpha = 0.45; g.strokeStyle = p.line;
  for (const s of R.sectors) { g.beginPath(); g.moveTo(Math.cos(s.a) * radius * 0.2, Math.sin(s.a) * radius * 0.2); g.lineTo(Math.cos(s.a) * radius * 1.02, Math.sin(s.a) * radius * 1.02); g.stroke(); }
  g.globalAlpha = 1;
  const span = Math.max(6, R.n * 0.35), live = new Array<number>(R.sectors.length).fill(0);
  for (const s of R.seeds) {
    if (s.born > pos + 1 || (s.born === pos + 1 && f <= 0)) continue;
    const x = s.x * radius, y = s.y * radius, enter = s.born === pos + 1 ? f : 1;
    if (s.died >= 0 && s.died <= pos) {
      if (s.from < 0 || true) { g.globalAlpha = 0.5; g.strokeStyle = s.died === pos ? p.red : p.dim; g.beginPath(); g.arc(x, y, dot * 0.75, 0, 7); g.stroke(); g.globalAlpha = 1; }
      continue;
    }
    live[s.dir]++;
    const last = Math.max(s.born, lastTouch(s.touch, pos)), age = Math.min(1, (t - last) / span);
    g.fillStyle = mix(age < 0.35 ? p.indigo : p.old, age < 0.35 ? p.cyan : p.indigo, age < 0.35 ? 1 - age / 0.35 : 1 - (age - 0.35) / 0.65);
    g.beginPath(); g.arc(x, y, dot * enter * (last === pos ? 1.35 - 0.2 * Math.min(1, f * 2) : 1), 0, 7); g.fill();
    if (last === pos && s.touch.length) { g.strokeStyle = s.born === pos ? p.green : p.cyan; g.globalAlpha = Math.max(0.15, 0.9 - f); g.beginPath(); g.arc(x, y, dot * (1.9 + f * 1.6), 0, 7); g.stroke(); g.globalAlpha = 1; }
    if (s.from >= 0 && s.born === pos) { const a = R.seeds[s.from]; g.strokeStyle = p.violet; g.globalAlpha = 0.8 * (1 - f); g.beginPath(); g.moveTo(a.x * radius, a.y * radius); g.quadraticCurveTo(0, 0, x, y); g.stroke(); g.globalAlpha = 1; }
    if (o.hover === s.path) { g.strokeStyle = p.text; g.lineWidth = 2; g.beginPath(); g.arc(x, y, dot + 4, 0, 7); g.stroke(); g.lineWidth = 1; }
  }
  if (o.labels) {
    g.font = `400 ${o.font ?? 12}px 'Geologica Variable', sans-serif`; g.textBaseline = "middle";
    // The largest folders come first. Where two names would touch, the smaller folder moves along its edge, or stays unnamed.
    const f = o.font ?? 12, used: [number, number, number][] = [];
    R.sectors.map((s, i) => ({ s, n: live[i] })).filter((x) => x.n && (x.s.b - x.s.a) * radius > f * 0.7).sort((a, b) => b.n - a.n).forEach(({ s, n }) => {
      const text = `${s.name}  ${n}`, w = g.measureText(text).width; for (const u of [0.5, 0.34, 0.66, 0.15, 0.85]) { const m = s.a + (s.b - s.a) * u, c = Math.cos(m), mid = Math.abs(c) < 0.18, x = c * radius * 1.055, y = Math.sin(m) * radius * 1.055 + (mid ? Math.sign(Math.sin(m)) * 6 : 0), left = mid ? x - w / 2 : c > 0 ? x : x - w; if (used.some((b) => left < b[0] + b[2] + 6 && b[0] < left + w + 6 && Math.abs(b[1] - y) < f * 1.25)) continue; used.push([left, y, w]); g.fillStyle = p.dim; g.textAlign = "left"; g.fillText(text, left, y); break; }
    });
    g.textAlign = "left";
  }
  g.restore();
}
export const hitRings = (R: Rings, pos: number, x: number, y: number, radius: number) => {
  let best: Seed | null = null, d = 13;
  for (const s of R.seeds) { if (s.born > pos) continue; const e = Math.hypot(s.x * radius - x, s.y * radius - y); if (e < d) { d = e; best = s; } }
  return best;
};
