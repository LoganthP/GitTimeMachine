/**
 * The Remotion composition behind Journey video. Every frame is computed from `lives`, the exact list of
 * file changes between commits, so the film shows what happened and nothing else.
 */
import { useLayoutEffect, useRef } from "react";
import { useCurrentFrame, useVideoConfig } from "remotion";
import { date, num, short } from "./format";
import type { Colors } from "./parts/canvas";
import { countAt, drawRings, rings, type Lives } from "./rings";

export interface FilmProps extends Record<string, unknown> { lives: Lives; title: string; stops: { pos: number; caption: string }[]; seconds: number; authors: boolean; colors: Colors }
export const FPS = 30, INTRO = 1.6, OUTRO = 2;
/** How long each part of the film gets. Named scenes are held; the commits between them pass by faster. */
export function schedule(n: number, stops: { pos: number }[], seconds: number) {
  const hold = stops.length ? Math.min(1.5, (seconds * 0.5) / stops.length) : 0, move = Math.max(0.5, seconds - hold * stops.length), keys: [t: number, pos: number][] = [[0, 0]];
  let t = 0, p = 0;
  for (const s of stops) { t += (Math.abs(s.pos - p) / Math.max(1, n - 1)) * move; keys.push([t, s.pos]); t += hold; keys.push([t, s.pos]); p = s.pos; }
  if (p < n - 1) { t += ((n - 1 - p) / Math.max(1, n - 1)) * move; keys.push([t, n - 1]); }
  return { keys, length: Math.max(t, 0.5) };
}
export const at = (keys: [number, number][], t: number) => { for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) { const [a, p] = keys[i - 1], [b, q] = keys[i]; return b === a ? q : p + (q - p) * ((t - a) / (b - a)); } return keys[keys.length - 1][1]; };
export const frames = (n: number, stops: { pos: number }[], seconds: number) => Math.ceil((INTRO + schedule(n, stops, seconds).length + OUTRO) * FPS);

const cache = new WeakMap<Lives, ReturnType<typeof rings>>();
const ringsOf = (l: Lives) => { let r = cache.get(l); if (!r) { r = rings(l); cache.set(l, r); } return r; };
export function paintFilm(g: CanvasRenderingContext2D, W: number, H: number, frame: number, o: FilmProps) {
  const L = o.lives, R = ringsOf(L), n = L.commits.length, p = o.colors, u = Math.min(W, H) / 1080, wide = W > H, t = frame / FPS - INTRO, S = schedule(n, o.stops, o.seconds), pos = Math.max(0, Math.min(n - 1, at(S.keys, Math.max(0, t)))), i = Math.floor(pos + 1e-6), c = L.commits[i];
  const bg = g.createRadialGradient(W * 0.7, H * 0.1, 0, W * 0.7, H * 0.1, Math.max(W, H)); bg.addColorStop(0, p.raise); bg.addColorStop(0.55, p.bg); bg.addColorStop(1, p.deep); g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const fit = (s: string, w: number) => { let k = s.length; while (k > 1 && g.measureText(k < s.length ? `${s.slice(0, k)}…` : s).width > w) k--; return k < s.length ? `${s.slice(0, k).trimEnd()}…` : s; };
  const say = (s: string, x: number, y: number, size: number, weight: number, color: string, w: number, alpha = 1) => { g.globalAlpha = alpha; g.font = `${weight} ${size * u}px 'Geologica Variable', sans-serif`; g.fillStyle = color; g.fillText(fit(s, w), x, y); g.globalAlpha = 1; };
  const ease = (x: number) => { const k = Math.max(0, Math.min(1, x)); return k * k * (3 - 2 * k); }, intro = 1 - ease((t + 0.55) / 0.6), end = ease((t - S.length - 0.2) / 0.6), m = 64 * u;
  const cx = wide ? W * 0.665 : W / 2, cy = wide ? H * 0.47 : H * 0.56, r = (wide ? H * 0.39 : Math.min(W * (H > W * 1.4 ? 0.33 : 0.42), H * 0.3)) * (0.94 + 0.06 * ease((t + INTRO) / 1.4));
  g.textBaseline = "alphabetic"; g.textAlign = "left";
  drawRings(g, R, pos, cx, cy, r, p, { labels: wide || H > W * 1.4, font: 20 * u });
  const left = wide ? W * 0.36 : W - m * 2, vis = 1 - intro, stop = o.stops.find((s) => s.pos === i && s.caption);
  if (vis > 0) { say(date(c.time), m, m + 76 * u, wide ? 92 : 84, 200, p.text, left, vis); say(c.summary, m, m + 134 * u, 32, 400, p.text, left, vis); say(`${o.authors ? `${c.author}, ` : ""}${short(c.oid)}`, m, m + 178 * u, 24, 400, p.dim, left, vis); if (stop) say(stop.caption, m, m + 238 * u, 38, 500, p.cyan, left, vis); }
  if (wide && vis > 0) { say(num(countAt(R, i)), m, H - 210 * u, 88, 200, p.text, left, vis); say("files", m, H - 172 * u, 24, 400, p.dim, left, vis); }
  // The history as a strip, with scenes marked.
  const x0 = m, x1 = W - m, y = H - 70 * u, X = (k: number) => x0 + (n > 1 ? k / (n - 1) : 0) * (x1 - x0), top = Math.log2(2 + L.commits.reduce((a, b) => Math.max(a, b.adds + b.dels), 0)), step = Math.max(1, Math.floor(n / 400));
  for (let k = 0; k < n; k += step) { const h = (Math.log2(1 + L.commits[k].adds + L.commits[k].dels) / top) * 48 * u; g.globalAlpha = k <= i ? 0.95 : 0.25; g.fillStyle = L.commits[k].merge ? p.violet : p.indigo; g.fillRect(X(k) - Math.max(1, 1.5 * u), y - h, Math.max(2, 3 * u), h); }
  g.globalAlpha = 1; g.fillStyle = p.line; g.fillRect(x0, y + 6 * u, x1 - x0, 2 * u); g.fillStyle = p.cyan; g.fillRect(x0, y + 5 * u, X(pos) - x0, 4 * u);
  for (const s of o.stops) { g.fillStyle = s.pos <= i ? p.cyan : p.dim; const x = X(s.pos), d = 7 * u; g.beginPath(); g.moveTo(x, y + 7 * u - d); g.lineTo(x + d, y + 7 * u); g.lineTo(x, y + 7 * u + d); g.lineTo(x - d, y + 7 * u); g.fill(); }
  say(`Commit ${num(i + 1)} of ${num(n)}`, m, H - 26 * u, 22, 400, p.dim, W / 2);
  if (intro > 0 || end > 0) {
    const a = Math.max(intro, end); g.globalAlpha = a * 0.93; g.fillStyle = p.bg; g.fillRect(0, 0, W, H); g.globalAlpha = 1; g.textAlign = "center";
    say(o.title, W / 2, H / 2 - 10 * u, wide ? 104 : 80, 200, p.text, W - m * 2, a);
    const people = new Set(L.commits.map((x) => x.email)).size;
    say(intro > 0 ? `${date(L.commits[0].time)} to ${date(L.commits[n - 1].time)}` : `${num(n)} commits, ${num(countAt(R, n - 1))} files${o.authors ? `, ${people} ${people === 1 ? "person" : "people"}` : ""}`, W / 2, H / 2 + 56 * u, 34, 400, p.dim, W - m * 2, a); g.textAlign = "left";
  }
}
export function JourneyFilm(p: FilmProps) {
  const frame = useCurrentFrame(), { width, height } = useVideoConfig(), ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => { paintFilm(ref.current!.getContext("2d")!, width, height, frame, p); });
  return <canvas ref={ref} width={width} height={height} style={{ width, height }} />;
}
