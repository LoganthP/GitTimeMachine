/**
 * Puts the app's own 3D graph on the landing page: the same layout and the same drawing code as the 3D Observatory.
 */
import { canDraw, Engine, type Look } from "../observatory/engine";
import { Dag, type Layout, type Level, type Scene } from "../observatory/model";

type Ref = [commit: number, name: string, kind: string, head: number];
const HUES = ["#8b95ff", "#56c596", "#e8b865", "#5fb4f0", "#f08fb0", "#c9b0ff", "#7fd1c7", "#e69a6a"];
const PAINT = { bg: "#0b0e11", text: "#e9edf1", dim: "#9ba6b2", cyan: "#4fd6ea", violet: "#bd98ff", amber: "#e8b865", dark: true };

interface V3 { sub(v: V3): V3; add(v: V3): V3; multiplyScalar(n: number): V3 }
export interface Picked { id: string; text: string; time: number; author: string; files: number; adds: number; dels: number; merge: boolean; many: number }

export function graph(cv: HTMLCanvasElement, names: HTMLElement, on: { pick: (p: Picked | null) => void; lost: () => void; touched: () => void }) {
  let dag: Dag | null = null, layout: Layout = "orbit", level: Level = 0, spread = -1;
  const choose = (node: number) => {
    if (!dag || !e) return; const g = shown!;
    if (node < 0) { e.setMark({ lit: null, links: null, chosen: [], chosenLink: null }); on.pick(null); return; }
    const v = g.nodes[node], c = v.members[v.members.length - 1], s = dag.s, up = dag.ancestors(c), down = dag.descendants(c), lit = new Uint8Array(g.nodes.length), links = new Set<number>();
    for (let i = 0; i < dag.n; i++) if ((up[i] || down[i]) && g.at[i] >= 0) lit[g.at[i]] = 1;
    lit[node] = 1; g.links.forEach((l, i) => { if (lit[l.a] && lit[l.b]) links.add(i); });
    e.setMark({ lit, links, chosen: [node], chosenLink: null });
    on.pick({ id: s.oid[c].slice(0, 7), text: s.sum[c], time: s.time[c], author: s.authors[s.author[c]], files: s.files[c], adds: s.adds[c], dels: s.dels[c], merge: s.parents[c].length > 1, many: v.members.length });
  };
  const e = new Engine(cv, names, { hover: () => {}, pick: (n) => choose(n), open: (n) => choose(n), moved: () => {}, did: () => on.touched(), lost: on.lost });
  // On a page, the wheel and an upward swipe belong to the page.
  const ctl = (e as unknown as { ctl: { enableZoom: boolean; enablePan: boolean } }).ctl; ctl.enableZoom = false; ctl.enablePan = false; cv.style.touchAction = "pan-y";
  e.setPaint(PAINT);
  // Room is left beside the graph for the words.
  const inner = e as unknown as { go: (p: V3, q: V3, ms?: number) => void }, go = inner.go.bind(e); let back = 1; inner.go = (p, q, ms) => go(back === 1 ? p : p.sub(q).multiplyScalar(back).add(q), q, ms);
  let shown: ReturnType<Dag["graph"]> | null = null;
  const draw = (fresh: boolean) => {
    if (!dag) return; const s = dag.s, g = dag.graph({ level, flip: new Set(), scope: null, hidden: new Set() }); dag.place(g, { layout, pauses: false, depth: 1 }); shown = g;
    const hue = (l: number) => (l === 0 ? PAINT.cyan : HUES[(l - 1) % HUES.length]), text: Look["text"] = [], tagged = g.nodes.map(() => false);
    g.nodes.forEach((v, i) => {
      if (v.kind !== "commit") { const t = v.members.flatMap((c) => dag!.refs.get(c)?.filter((r) => r.kind === "tag").map((r) => r.name) ?? []), L = s.lines[v.line]; if (t.length || L.name || L.given) text.push({ i, kind: "group", rank: 4 - Math.min(2, v.members.length / 60), text: v.kind === "branch" ? (L.name ?? L.given) : (t[t.length - 1] ?? "") }); }
      for (const r of v.kind === "commit" ? (dag!.refs.get(v.seq) ?? []) : []) { if (r.kind === "tag") tagged[i] = true; text.push({ i, kind: r.head ? "head" : r.kind === "tag" ? "tag" : "branch", rank: r.head ? 0 : r.kind === "tag" ? 3 : 2, text: r.name }); }
    });
    const look: Look = {
      color: g.nodes.map((v) => hue(v.kind === "period" ? 0 : v.line)), linkColor: g.links.map((l) => { const a = g.nodes[l.a], b = g.nodes[l.b]; return hue(a.line === b.line ? a.line : l.first ? a.line : b.line || a.line); }),
      ring: g.nodes.map((v) => (v.kind === "commit" && s.parents[v.seq].length > 1 ? "merge" : "")), tagged, head: s.head === null ? -1 : g.at[s.head], text: text.filter((t) => t.text),
    };
    e.setMark({ lit: null, links: null, chosen: [], chosenLink: null }); e.setGraph(g, look); e.setLinks("all", dag.n > 500 ? 0.8 : 1.15); on.pick(null);
    back = cv.clientWidth > 1000 ? (layout === "rope" ? 1.05 : (dag.n > 500 ? 1.42 : 1.22) * (cv.clientWidth < 1300 ? 1.12 : 1)) : 1.04; e.preset(layout === "rope" ? "along" : "home", fresh ? 0 : 900); back = 1;
  };
  return {
    engine: e,
    show(s: Scene & { refs: Ref[] }, how: Layout) {
      const refs = new Map<number, { name: string; kind: string; head: boolean }[]>(); for (const [c, name, kind, head] of s.refs) refs.set(c, [...(refs.get(c) ?? []), { name, kind, head: !!head }]);
      const fresh = !dag; dag = new Dag(s, refs); layout = how; level = (dag.n > 1200 ? (dag.periods.length ? 3 : 2) : 0) as Level; spread = dag.n; draw(fresh);
    },
    arrange(how: Layout) { layout = how; draw(false); },
    grow() { e.reveal(spread > 500 ? 3600 : 3200); },
    clear() { choose(-1); },
    calm(yes: boolean) { e.still = yes; e.flow = !yes; },
    size: () => shown?.nodes.length ?? 0,
  };
}
export { canDraw };
export { field } from "./field";
