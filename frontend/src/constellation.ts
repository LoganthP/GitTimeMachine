/** Places for the star map. No drawing, no network. */
export interface Star { x: number; y: number; z: number }
export interface Tick { x: number; y: number; z: number; text: string }
export interface Sky { stars: Star[]; /** Points between two stars on the way history took. */ way: (from: number, to: number, u: number) => Star; /** How much of a turn lies between two commits. */ arc: (from: number, to: number) => number; ticks: Tick[]; guide: Star[]; extent: number; unit: string | null; crowded: number }
const TAU = Math.PI * 2, polar = (a: number, r: number, z: number): Star => ({ x: Math.cos(a) * r, y: Math.sin(a) * r, z }), smooth = (t: number) => t * t * (3 - 2 * t);
const month = (d: Date) => d.toLocaleString("en-GB", { month: "short" });

/** The main line winds outwards as a spiral, one step per commit. Side branches run on parallel tracks outside it. */
export function track(lanes: number[]) {
  const n = lanes.length, wide = Math.min(6, Math.max(0, ...lanes.slice(0, 60000))), gap = 58 + wide * 13, b = gap / TAU, step = 17;
  return (i: number, l: number): Star => { const th = Math.sqrt((2 * step * (i + 8)) / b), r = b * th + Math.min(l, 6) * 13; return { x: Math.cos(th) * r, y: Math.sin(th) * r, z: n > 1 ? i / (n - 1) - 0.5 : 0 }; };
}
export const spiral = (lanes: number[]): Star[] => { const f = track(lanes); return lanes.map((l, i) => f(i, l)); };
const reach = (s: Star[]) => { let r = 60; for (const p of s) r = Math.max(r, Math.hypot(p.x, p.y)); return r; };

/** Every commit takes the same room, however much time lies between two of them. */
export function byOrder(lanes: number[], time: number[]): Sky {
  const f = track(lanes), stars = lanes.map((l, i) => f(i, l)), n = lanes.length, ticks: Tick[] = [], guide: Star[] = [], step = Math.max(1, Math.floor(n / 1500)); for (let i = 0; i < n; i += step) guide.push(f(i, 0));
  for (const u of [(d: Date) => `${d.getDate()} ${month(d)}`, (d: Date) => `${month(d)} ${d.getFullYear()}`, (d: Date) => `Q${Math.floor(d.getMonth() / 3) + 1} ${d.getFullYear()}`, (d: Date) => String(d.getFullYear())]) { ticks.length = 0; let was = ""; for (let i = 0; i < n; i++) { const t = u(new Date(time[i] * 1000)); if (t !== was && !ticks.some((x) => x.text === t)) { const p = f(i, 0), k = 1 - 15 / Math.hypot(p.x, p.y); ticks.push({ x: p.x * k, y: p.y * k, z: p.z, text: t }); } was = t; } if (ticks.length <= 26) break; }
  return { stars, ticks: ticks.slice(0, 40), guide, extent: reach(stars), unit: null, crowded: 0, arc: (a, b) => (Math.sqrt(b + 8) - Math.sqrt(a + 8)) * Math.sqrt((34 * TAU) / (58 + Math.min(6, Math.max(lanes[a], lanes[b])) * 13)) / TAU, way: (a, b, u) => { const l = lanes[a] + (lanes[b] - lanes[a]) * smooth(u); return f(a + (b - a) * u, l); } };
}

/** A clock of the calendar: one turn is one day, week, month, quarter or year, and a direction always means the same part of it. Commits that fall together gather in a swarm. */
export function byTime(lanes: number[], time: number[]): Sky {
  const n = lanes.length, at = (s: number) => new Date(s * 1000), lo = time.reduce((a, b) => Math.min(a, b), time[0] ?? 0), hi = time.reduce((a, b) => Math.max(a, b), lo), floor = { day: (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()), week: (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)), month: (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1), quarter: (d: Date) => new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3, 1), year: (d: Date) => new Date(d.getFullYear(), 0, 1) };
  const next = { day: (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1), week: (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7), month: (d: Date) => new Date(d.getFullYear(), d.getMonth() + 1, 1), quarter: (d: Date) => new Date(d.getFullYear(), d.getMonth() + 3, 1), year: (d: Date) => new Date(d.getFullYear() + 1, 0, 1) }, days = (hi - lo) / 86400;
  const unit: keyof typeof floor = days <= 8 ? "day" : days <= 60 ? "week" : days <= 270 ? "month" : days <= 1000 ? "quarter" : "year", edges: number[] = []; let d = floor[unit](at(lo)); while (d.getTime() / 1000 <= hi && edges.length < 400) { edges.push(d.getTime() / 1000); d = next[unit](d); } edges.push(d.getTime() / 1000);
  const turn = (t: number) => { let a = 0, b = edges.length - 2; while (a < b) { const m = (a + b + 1) >> 1; if (edges[m] <= t) a = m; else b = m - 1; } return a + (t - edges[a]) / (edges[a + 1] - edges[a]); };
  const turns = edges.length - 1, gap = Math.max(46, Math.min(110, 420 / turns)), r0 = 34, span = Math.max(1, hi - lo), on = (t: number, l = 0): Star => { const k = turn(t); return polar(k * TAU - Math.PI / 2, r0 + k * gap + Math.min(l, 6) * Math.min(9, gap / 9), (t - lo) / span - 0.5); };
  // Two stars never lie on top of each other: later ones step outwards and aside until they find room.
  const cell = 7.4, taken = new Map<string, true>(), key = (x: number, y: number) => `${Math.round(x / cell)},${Math.round(y / cell)}`; let crowded = 0;
  const stars = lanes.map((l, i) => { const p = on(time[i], l), out = Math.atan2(p.y, p.x); for (let k = 0; k < 900; k++) { const a = k * 2.39996, r = 4.6 * Math.sqrt(k), x = p.x + Math.cos(out + a) * r, y = p.y + Math.sin(out + a) * r, q = key(x, y); if (taken.has(q)) continue; taken.set(q, true); if (k > 12) crowded++; return { x, y, z: p.z }; } return p; });
  const guide: Star[] = []; for (let i = 0; i <= turns * 90; i++) { const e = Math.min(turns - 1, Math.floor(i / 90)), t = edges[e] + ((i - e * 90) / 90) * (edges[e + 1] - edges[e]); guide.push(on(t)); }
  const name = { day: (x: Date) => `${x.getDate()} ${month(x)}`, week: (x: Date) => `Week of ${x.getDate()} ${month(x)}`, month: (x: Date) => `${month(x)} ${x.getFullYear()}`, quarter: (x: Date) => `Q${Math.floor(x.getMonth() / 3) + 1} ${x.getFullYear()}`, year: (x: Date) => String(x.getFullYear()) }[unit], every = Math.ceil(turns / 14);
  const ticks = edges.slice(0, -1).flatMap((t, i) => (i % every ? [] : [{ ...on(t + 1), text: name(at(t)) }]));
  return { stars, ticks, guide, extent: Math.max(reach(stars), r0 + turns * gap * 0.9), unit, crowded: n ? crowded / n : 0, arc: (a, b) => Math.abs(turn(time[b]) - turn(time[a])), way: (a, b, u) => { const s = stars[a], e = stars[b], p = on(time[a] + (time[b] - time[a]) * u, 0), p0 = on(time[a], 0), p1 = on(time[b], 0), w = 1 - u; return { x: p.x + (s.x - p0.x) * w + (e.x - p1.x) * u, y: p.y + (s.y - p0.y) * w + (e.y - p1.y) * u, z: s.z + (e.z - s.z) * u }; } };
}
