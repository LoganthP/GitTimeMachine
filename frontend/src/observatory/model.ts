/**
 * The commit graph as the 3D view sees it. Nothing here draws, and nothing here invents a link:
 * a link between two shown things exists only if a parent link exists between commits inside them.
 */
export interface Line { name: string | null; given: string; tip: number; first: number; fork: number | null; join: number | null; n: number }
export interface Scene {
  head: number | null; oid: string[]; sum: string[]; time: number[]; written: number[]; parents: number[][]; lost: number[]; author: number[]; authors: string[]; keys: string[];
  files: number[]; adds: number[]; dels: number[]; line: number[]; order: number[]; step: number[]; early: number; lines: Line[];
}
export type Level = 0 | 1 | 2 | 3;
export type Layout = "orbit" | "clusters" | "rope" | "lanes" | "helix" | "people" | "free";
export type Kind = "commit" | "branch" | "run" | "period";
export interface Node { key: string; kind: Kind; members: number[]; seq: number; line: number; x: number; y: number; z: number; r: number; /** The direction history runs in at this place. */ dir: [number, number, number]; /** Its place in the replay order. */ born: number }
/** From child to parent. `n` counts the parent links it stands for, `first` says that one of them is a first parent. */
export interface Link { a: number; b: number; n: number; first: boolean; /** Places between parent and child that the drawn curve passes, as x, y, z. */ via?: number[] }
/** A date written beside the history. */
export interface Mark { i: number; x: number; y: number; z: number; text: string }
export interface Graph { nodes: Node[]; links: Link[]; at: Int32Array; cut: number; byKey: Map<string, number>; marks: Mark[] }

export class Dag {
  kids: number[][]; rank: Int32Array; run: Int32Array; period: Int32Array; runs: number[][] = []; periods: number[][] = [];
  keys = new Map<string, number>();
  constructor(public s: Scene, public refs: Map<number, { name: string; kind: string; head: boolean }[]>) {
    const n = s.oid.length;
    this.kids = Array.from({ length: n }, () => []); s.parents.forEach((ps, c) => new Set(ps).forEach((p) => this.kids[p].push(c)));
    this.rank = new Int32Array(n); s.order.forEach((c, i) => { this.rank[c] = i; });
    this.run = new Int32Array(n).fill(-1); this.period = new Int32Array(n).fill(-1);
    s.oid.forEach((o, i) => this.keys.set(o.slice(0, 10), i));
    this.group();
  }
  get n() { return this.s.oid.length; }
  short = (i: number) => this.s.oid[i].slice(0, 10);
  /** The commits of a line, oldest first. */
  members(l: number) { const out: number[] = [], L = this.s.lines[l]; let c = L.tip; for (;;) { out.push(c); if (c === L.first) break; c = this.s.parents[c][0]; } return out.reverse(); }

  /** Quiet stretches: six or more commits in a row without a branch, merge, name or end. Periods: the main line in even parts, broken at tags where one is near. */
  private group() {
    const { s } = this, landmark = (c: number) => this.kids[c].length !== 1 || s.parents[c].length !== 1 || s.lost[c] > 0 || this.refs.has(c);
    s.lines.forEach((_, l) => { let cur: number[] = []; const end = () => { for (let i = 0; i < cur.length; i += 60) { const part = cur.slice(i, i + 60); if (part.length >= 6) { part.forEach((c) => { this.run[c] = this.runs.length; }); this.runs.push(part); } } cur = []; }; for (const c of this.members(l)) if (landmark(c)) end(); else cur.push(c); end(); });
    if (!s.lines.length) return;
    const main = this.members(0), size = Math.max(12, Math.ceil(main.length / 60)), starts: number[] = [0];
    for (let i = size; i < main.length - size / 3; i += size) { let at = i; for (let d = 0; d < size / 3; d++) { const hit = [i - d, i + d].find((k) => this.refs.get(main[k])?.some((r) => r.kind === "tag")); if (hit !== undefined) { at = hit + 1; break; } } if (at > starts[starts.length - 1] + 2 && at < main.length) starts.push(at); }
    if (starts.length < 3) return;
    starts.forEach((a, k) => { const part = main.slice(a, starts[k + 1]); part.forEach((c) => { this.period[c] = k; }); this.periods.push(part); });
    // A side line that begins and ends inside one part belongs to it. Longer ones stay visible beside the parts.
    for (let round = 0, moved = true; moved && round < 6; round++) { moved = false; s.lines.forEach((L, l) => { if (!l || this.period[L.tip] >= 0 || L.fork === null || L.join === null) return; const p = this.period[L.fork]; if (p < 0 || this.period[L.join] !== p) return; const m = this.members(l); if (m.some((c) => [...s.parents[c], ...this.kids[c]].some((o) => s.line[o] !== l && this.period[o] !== p))) return; m.forEach((c) => { this.period[c] = p; this.periods[p].push(c); }); moved = true; }); }
    for (const p of this.periods) p.sort((a, b) => this.rank[a] - this.rank[b]);
  }

  /** The key of what a commit is drawn as, given the level and the groups opened or closed by hand. */
  rep(c: number, level: Level, flip: Set<string>): string {
    const shut = (k: string, byLevel: boolean) => byLevel !== flip.has(k), p = this.period[c], l = this.s.line[c], r = this.run[c];
    if (p >= 0) { const k = this.periodKey(p); if (shut(k, level === 3)) return k; }
    if (l > 0 && this.s.lines[l].n > 1) { const k = this.lineKey(l); if (shut(k, level >= 1)) return k; }
    if (r >= 0) { const k = this.runKey(r); if (shut(k, level === 2)) return k; }
    return this.short(c);
  }
  lineKey = (l: number) => `b${this.short(this.s.lines[l].first)}`;
  runKey = (r: number) => `r${this.short(this.runs[r][0])}`;
  periodKey = (p: number) => `p${this.short(this.periods[p][0])}`;
  /** Everything a key stands for, or null if this history does not know it. */
  resolve(key: string): { kind: Kind; members: number[]; line: number } | null {
    const c = this.keys.get(key.slice(-10)); if (c === undefined) return null;
    if (key.length === 10) return { kind: "commit", members: [c], line: this.s.line[c] };
    if (key[0] === "b") return { kind: "branch", members: this.members(this.s.line[c]), line: this.s.line[c] };
    if (key[0] === "r" && this.run[c] >= 0) return { kind: "run", members: this.runs[this.run[c]], line: this.s.line[c] };
    if (key[0] === "p" && this.period[c] >= 0) return { kind: "period", members: this.periods[this.period[c]], line: 0 };
    return null;
  }

  private walk(from: number[], next: (c: number) => number[]) { const seen = new Uint8Array(this.n), st = [...from]; while (st.length) { const c = st.pop()!; if (seen[c]) continue; seen[c] = 1; st.push(...next(c)); } return seen; }
  ancestors = (c: number) => this.walk([c], (x) => this.s.parents[x]);
  descendants = (c: number) => this.walk([c], (x) => this.kids[x]);
  /** The shortest chain of parent links from a commit down to one of its ancestors. */
  path(from: number, down: number): number[] | null {
    const prev = new Map<number, number>([[from, -1]]); let edge = [from];
    while (edge.length && !prev.has(down)) { const next: number[] = []; for (const c of edge) for (const p of this.s.parents[c]) if (!prev.has(p)) { prev.set(p, c); next.push(p); } edge = next; }
    if (!prev.has(down)) return null;
    const out = [down]; while (out[out.length - 1] !== from) out.push(prev.get(out[out.length - 1])!);
    return out.reverse();
  }
  /** How two commits relate: straight descent, or down to the newest commit both descend from, or nothing at all. */
  relate(a: number, b: number): { kind: "same" | "descends" | "diverged" | "unrelated"; path: number[]; base: number | null } {
    if (a === b) return { kind: "same", path: [a], base: a };
    const A = this.ancestors(a), B = this.ancestors(b);
    if (A[b]) return { kind: "descends", path: this.path(a, b)!, base: b };
    if (B[a]) return { kind: "descends", path: this.path(b, a)!, base: a };
    let base = -1; for (let i = this.n - 1; i >= 0; i--) if (A[i] && B[i] && (base < 0 || this.rank[i] > this.rank[base])) { base = i; }
    return base < 0 ? { kind: "unrelated", path: [], base: null } : { kind: "diverged", path: [...new Set([...this.path(a, base)!, ...this.path(b, base)!])], base };
  }
  /** From a commit up to the first commit of the main line that contains it. */
  intoMain(c: number): number[] | null {
    if (this.s.line[c] === 0) return [c];
    const D = this.descendants(c); let to = -1; for (const m of this.members(0)) if (D[m]) { to = m; break; }
    return to < 0 ? null : this.path(to, c)!.reverse();
  }

  /** Contracts the graph to what is shown. `scope` limits it to some commits; links that lead out of it are counted, never bent around. */
  graph(o: { level: Level; flip: Set<string>; scope: Uint8Array | null; hidden: Set<number> }): Graph {
    const nodes: Node[] = [], at = new Int32Array(this.n).fill(-1), byKey = new Map<string, number>();
    for (const c of this.s.order) {
      if ((o.scope && !o.scope[c]) || o.hidden.has(this.s.line[c])) continue;
      const key = this.rep(c, o.level, o.flip); let i = byKey.get(key);
      if (i === undefined) { i = nodes.length; byKey.set(key, i); const k = key.length === 10 ? "commit" : key[0] === "b" ? "branch" : key[0] === "r" ? "run" : "period"; nodes.push({ key, kind: k, members: [], seq: c, line: this.s.line[c], x: 0, y: 0, z: 0, r: 1, dir: [1, 0, 0], born: this.rank[c] }); }
      nodes[i].members.push(c); at[c] = i;
    }
    const L = new Map<number, Link>(), links: Link[] = []; let cut = 0;
    for (let c = 0; c < this.n; c++) this.s.parents[c].forEach((p, k) => {
      if (at[c] < 0 !== at[p] < 0) { cut++; return; }
      if (at[c] < 0 || at[c] === at[p]) return;
      const id = at[c] * nodes.length + at[p]; let l = L.get(id);
      if (!l) { l = { a: at[c], b: at[p], n: 0, first: false }; L.set(id, l); links.push(l); }
      l.n++; if (!k) l.first = true;
    });
    return { nodes, links, at, cut, byKey, marks: [] };
  }

  /** Puts nodes in place. Along x, everything stands in replay order. Side lines take the nearest free place around the main line. */
  place(g: Graph, o: { layout: Layout; pauses: boolean; depth: number }) {
    const { nodes } = g, s = this.s, last = (v: Node) => (v.members.length ? this.rank[v.members[v.members.length - 1]] : 0);
    const seq = nodes.map((_, i) => i).sort((a, b) => last(nodes[a]) - last(nodes[b])), xs = new Float64Array(nodes.length);
    let x = 0, before = -1;
    for (const i of seq) {
      const v = nodes[i], t = s.time[v.members[v.members.length - 1]], big = v.kind !== "commit";
      v.r = big ? Math.min(11, 3.6 + 1.05 * Math.log2(v.members.length)) : 1.7 + Math.min(3.1, 0.3 * Math.log2(1 + s.adds[v.seq] + s.dels[v.seq]));
      if (before >= 0) x += 11 + (big ? v.r * 1.2 : 0) + (nodes[seq[before]].kind !== "commit" ? nodes[seq[before]].r * 1.2 : 0) + (o.pauses ? 5 * Math.log2(1 + Math.max(0, t - s.time[nodes[seq[before]].members[0]]) / 21600) : 0);
      xs[i] = x; before = before + 1;
    }
    const mid = x / 2, span = new Map<number, [number, number]>();
    nodes.forEach((v, i) => { v.x = xs[i] - mid; const l = v.kind === "period" ? 0 : v.line; if (!l) return; const L = s.lines[l], ends = [L.fork, L.join].map((c) => (c === null || g.at[c] < 0 ? v.x : nodes[g.at[c]].x)), e = span.get(l) ?? [Infinity, -Infinity]; span.set(l, [Math.min(e[0], v.x, ends[0]), Math.max(e[1], v.x, ends[1])]); });
    const free: number[] = [], slot = new Map<number, number>();
    for (const [l, [a, b]] of [...span].sort((p, q) => p[1][0] - q[1][0] || p[0] - q[0])) { let k = free.findIndex((e) => e < a - 4); if (k < 0) k = free.length; free[k] = b; slot.set(l, k + 1); }
    const who = new Map<number, number>(); if (o.layout === "people") { const n = new Map<number, number>(); for (const v of nodes) for (const c of v.members) n.set(s.author[c], (n.get(s.author[c]) ?? 0) + 1); [...n].sort((a, b) => b[1] - a[1]).forEach(([a], i) => who.set(a, i)); }
    if (o.layout === "orbit") this.orbit(g, slot, x, mid, o.depth); else if (o.layout === "clusters") this.clusters(g, o.depth); else {
      const turn = (Math.PI * 2) / Math.max(24, Math.sqrt(nodes.length) * 5.2), R = 11 / turn, pitch = 46;
      for (const v of nodes) {
        const k = v.kind === "period" ? 0 : (slot.get(v.line) ?? 0), ang = (k - 1) * GOLD + Math.PI / 2, rad = k ? 15 + 8.5 * Math.sqrt(k) : 0; v.dir = [1, 0, 0];
        if (o.layout === "lanes") { v.y = k ? (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 13 : 0; v.z = k ? -k * 5 * o.depth : 0; }
        else if (o.layout === "people") { v.y = k ? (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 9 : 0; v.z = -(who.get(s.author[v.seq]) ?? 0) * 26 * o.depth; }
        else if (o.layout === "helix") { const u = (v.x + mid) / 11, a = u * turn, h = (u * turn) / (Math.PI * 2) * pitch, up = Math.sin(ang) * rad * 0.62, out = R + Math.cos(ang) * rad * 0.62 * o.depth; v.x = h - (((x / 11) * turn) / (Math.PI * 2) * pitch) / 2 + up; v.y = Math.sin(a) * out; v.z = Math.cos(a) * out; v.dir = unit([pitch / (Math.PI * 2 * R), Math.cos(a), -Math.sin(a)]); }
        else { v.y = Math.sin(ang) * rad; v.z = Math.cos(ang) * rad * o.depth; }
      }
      for (const l of g.links) l.via = undefined;
    }
    g.marks = o.layout === "free" ? [] : this.dates(g, o.layout);
  }

  /**
   * The history winds outwards round a hill: the first commit on top, the present at the foot, facing the viewer. One turn after another
   * gives the past a place of its own. Side lines swing out of the main line where they leave it and back where they join, so a branch is an arch and an open branch a loose end.
   */
  private orbit(g: Graph, slot: Map<number, number>, length: number, mid: number, depth: number) {
    const s = this.s, wide = [...slot.values()].sort((a, b) => a - b), big = wide[Math.floor(wide.length * 0.96)] ?? 0, rad = (k: number) => 13 + 7 * Math.sqrt(Math.min(k, 140)), band = big ? rad(big) * 0.62 : 0;
    const pitch = 40 + band * 1.7, r0 = 18, theta = (x: number) => ((-r0 + Math.sqrt(r0 * r0 + (pitch * x) / Math.PI)) * 2 * Math.PI) / pitch, end = theta(length), R = r0 + (pitch * end) / (2 * Math.PI), H = R * 0.42 * depth;
    const ends = new Map<number, [number, number, boolean]>();
    g.nodes.forEach((v) => { const l = v.kind === "period" ? 0 : v.line; if (!slot.has(l)) return; const L = s.lines[l], x = v.x + mid, f = L.fork !== null && g.at[L.fork] >= 0 ? g.nodes[g.at[L.fork]].x + mid : null, j = L.join !== null && g.at[L.join] >= 0 ? g.nodes[g.at[L.join]].x + mid : null, e = ends.get(l) ?? [Infinity, -Infinity, j === null]; ends.set(l, [Math.min(e[0], f ?? x, x), Math.max(e[1], j ?? x, x), j === null]); });
    const smooth = (t: number) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };
    /** How far a side line stands off at this moment: nothing where it leaves, all of it in the middle. */
    const swing = (l: number, x: number) => { const e = ends.get(l); if (!e) return 0; const w = Math.max(1, e[1] - e[0]), u = (x - e[0]) / w; return e[2] ? Math.max(0.55, smooth(u / 0.4)) * (1 + 0.25 * u) : Math.max(0.55, Math.min(smooth(u / 0.34), smooth((1 - u) / 0.34))); };
    const point = (x: number, k: number, e: number): [number, number, number] => {
      const t = theta(Math.max(0, x)), r = r0 + (pitch * t) / (2 * Math.PI), a = t - end + 1.05, turn = (k - 1) * GOLD + 0.5, off = k ? rad(k) * e : 0, rr = r + Math.cos(turn) * off * 0.62, up = Math.sin(turn) * off * 0.8 * depth;
      return [Math.cos(a) * rr, H * (Math.pow(1 - r / (R * 1.02), 1.35) - 0.34) + up, Math.sin(a) * rr];
    };
    const X = g.nodes.map((v) => v.x + mid), K = g.nodes.map((v) => (v.kind === "period" ? 0 : (slot.get(v.line) ?? 0))), E = g.nodes.map((v, i) => (K[i] ? swing(v.line, X[i]) : 0));
    g.nodes.forEach((v, i) => { [v.x, v.y, v.z] = point(X[i], K[i], E[i]); const a = point(X[i] - 0.5, K[i], K[i] ? swing(v.line, X[i] - 0.5) : 0), b = point(X[i] + 0.5, K[i], K[i] ? swing(v.line, X[i] + 0.5) : 0); v.dir = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]); });
    for (const l of g.links) {
      const x0 = X[l.b], x1 = X[l.a], arc = Math.abs(theta(Math.max(0, x1)) - theta(Math.max(0, x0))); l.via = undefined; if (arc < 0.5) continue;
      // Long links run along the history. Those that would circle it more than once take the short way over the hill instead.
      if (arc > Math.PI * 1.7) { const a = g.nodes[l.a], b = g.nodes[l.b]; l.via = [(a.x + b.x) / 2, Math.max(a.y, b.y) + Math.hypot(a.x - b.x, a.z - b.z) * 0.22 * depth, (a.z + b.z) / 2]; continue; }
      const n = Math.min(14, Math.ceil(arc / 0.42)), k = Math.max(K[l.a], K[l.b]), via: number[] = [], ka = K[l.a] === k ? E[l.a] : 0, kb = K[l.b] === k ? E[l.b] : 0;
      for (let i = 1; i < n; i++) { const u = i / n; via.push(...point(x0 + (x1 - x0) * u, k, !k ? 0 : ka && kb ? kb + (ka - kb) * u : ka ? ka * smooth(u / 0.3) : kb * smooth((1 - u) / 0.3))); } l.via = via;
    }
  }

  /** Every period of the main line and every side line becomes a coil of its own. Coils of the main line stand on a wide spiral, side lines beside the period they left. */
  private clusters(g: Graph, depth: number) {
    const s = this.s, size = Math.max(12, Math.ceil(this.members(0).length / 26)), place = new Map<number, number>(); this.members(0).forEach((c, i) => place.set(c, i));
    const groups = new Map<string, number[]>(), order = g.nodes.map((_, i) => i).sort((a, b) => this.rank[g.nodes[a].members[0]] - this.rank[g.nodes[b].members[0]]);
    for (const i of order) { const v = g.nodes[i], k = v.kind === "period" ? `m${Math.floor(this.period[v.members[0]] / 2)}` : v.line ? `b${v.line}` : this.periods.length ? `m${Math.floor(Math.max(0, this.period[v.seq]) / 2)}` : `m${Math.floor((place.get(v.seq) ?? 0) / size)}`; const m = groups.get(k); if (m) m.push(i); else groups.set(k, [i]); }
    const step = (i: number) => 8 + g.nodes[i].r * 1.6, reach = (m: number[]) => Math.sqrt((15 * m.reduce((a, i) => a + step(i), 0)) / Math.PI) + 9, main = [...groups].filter(([k]) => k[0] === "m"), side = [...groups].filter(([k]) => k[0] === "b");
    const near = new Map<string, [string, number[]][]>(), homeOf = new Map<number, string>(); main.forEach(([k, m]) => m.forEach((i) => homeOf.set(i, k)));
    for (const [k, m] of side) { const L = s.lines[+k.slice(1)]; let f = L.fork ?? L.join, hop = 0; while (f !== null && hop++ < 40 && !(g.at[f] >= 0 && homeOf.has(g.at[f]))) f = s.lines[s.line[f]].fork; const h = (f !== null && f !== undefined ? homeOf.get(g.at[f]) : undefined) ?? main[main.length - 1]?.[0] ?? ""; const a = near.get(h); if (a) a.push([k, m]); else near.set(h, [[k, m]]); }
    const coil = (m: number[], cx: number, cy: number, cz: number, spin: number) => { let along = 6; for (const i of m) { const p = 15, t = ((-3 + Math.sqrt(9 + (p * along) / Math.PI)) * 2 * Math.PI) / p, r = 3 + (p * t) / (2 * Math.PI), a = t + spin, v = g.nodes[i]; v.x = cx + Math.cos(a) * r; v.z = cz + Math.sin(a) * r; v.y = cy - r * 0.16 * depth; v.dir = unit([-Math.sin(a), 0, Math.cos(a)]); along += step(i); } };
    const list = main.length ? main : [["", []] as [string, number[]]], girth = list.map(([k, m]) => { const mine = near.get(k) ?? [], r = reach(m), ring = mine.reduce((a, [, x]) => a + reach(x) * 2, 0); return { r, out: mine.length ? Math.max(r + Math.max(...mine.map(([, x]) => reach(x))) + 8, ring / (Math.PI * 1.7)) + Math.max(...mine.map(([, x]) => reach(x))) : r }; });
    const wide = [...girth].sort((a, b) => a.out - b.out)[Math.floor(girth.length * 0.85)]?.out ?? 20, pitch = wide * 2 + 26; let t = 0; const spots = girth.map((q, n) => { if (n) { const r = Math.max(wide, (pitch * t) / (2 * Math.PI)); t += (girth[n - 1].out + q.out + 14) / Math.max(r, 30); } return t; }), end = spots[spots.length - 1] ?? 0, R = Math.max(wide, (pitch * end) / (2 * Math.PI));
    list.forEach(([k, m], n) => {
      const r = list.length === 1 ? 0 : Math.max(wide * 0.9, (pitch * spots[n]) / (2 * Math.PI)), a = spots[n] - end + 1.05, cx = Math.cos(a) * r, cz = Math.sin(a) * r, cy = (1 - r / R) * R * 0.3 * depth; coil(m, cx, cy, cz, a);
      const mine = near.get(k) ?? [], d0 = girth[n].r; let w = a - Math.PI * 0.8; for (const [, x] of mine) { const q = reach(x), d = Math.max(d0 + q + 8, girth[n].out - q), half = Math.asin(Math.min(0.95, q / d)) * 1.04; w += half; coil(x, cx + Math.cos(w) * d, cy + (d - d0) * 0.18 * depth, cz + Math.sin(w) * d, w + Math.PI); w += half; }
    });
    for (const l of g.links) l.via = undefined;
  }

  /** The dates that help to find one's way: the first commit of the main line in each day, month, quarter or year, whichever gives a handful. */
  private dates(g: Graph, layout: Layout): Mark[] {
    const s = this.s, main = g.nodes.map((v, i) => ({ i, t: s.time[v.members[0]], main: v.kind === "period" || !v.line })).filter((v) => v.main).sort((a, b) => this.rank[g.nodes[a.i].members[0]] - this.rank[g.nodes[b.i].members[0]]); if (main.length < 2) return [];
    const m = (d: Date) => d.toLocaleString("en-GB", { month: "short" }), units: ((d: Date) => string)[] = [(d) => `${d.getDate()} ${m(d)} ${d.getFullYear()}`, (d) => `${m(d)} ${d.getFullYear()}`, (d) => `Q${Math.floor(d.getMonth() / 3) + 1} ${d.getFullYear()}`, (d) => String(d.getFullYear())];
    for (const u of units) { const seen = new Set<string>(), out: Mark[] = []; for (const v of main) { const text = u(new Date(v.t * 1000)); if (seen.has(text)) continue; seen.add(text); const n = g.nodes[v.i], r = Math.hypot(n.x, n.z) || 1, in_ = layout === "orbit" ? 1 - (n.r + 10) / r : 1; out.push({ i: v.i, x: n.x * in_, y: layout === "orbit" ? n.y : n.y - n.r - 9, z: n.z * in_, text }); if (out.length > 18) break; } if (out.length <= 18) return out; }
    return [];
  }
}

const GOLD = 2.39996, unit = (v: [number, number, number]): [number, number, number] => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/** The kind a commit message states for itself, such as "fix" or "docs". */
export const typeOf = (sum: string, parents: number) => (parents > 1 ? "merge" : /^(feat|fix|docs|refactor|test|chore|perf|build|ci|style)[:(!]/.exec(sum)?.[1] ?? "other");
