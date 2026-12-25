// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Dag, type Layout, type Level, type Scene } from "./model";
import { hits, score } from "../parts/fuzzy";

/** A history built at random but repeatably: branches, merges of merges, several roots. Lines are found the way the server finds them. */
function make(n: number, seed: number) {
  let x = seed; const r = () => ((x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff), tips: number[] = [0], parents: number[][] = [[]];
  for (let i = 1; i < n; i++) { const k = Math.floor(r() * tips.length), roll = r(); if (roll < 0.01) { parents.push([]); tips.push(i); } else if (roll < 0.18 && tips.length > 1) { const j = (k + 1) % tips.length; parents.push([tips[k], tips[j]]); if (r() < 0.8) { tips[k] = i; tips.splice(j, 1); } else tips[k] = i; } else if (roll < 0.32) { parents.push([Math.max(0, i - 1 - Math.floor(r() * 12))]); tips.push(i); } else { parents.push([tips[k]]); tips[k] = i; } }
  const head = n - 1, line = new Array<number>(n).fill(-1), lines: Scene["lines"] = [], walk = (tip: number, join: number | null) => { if (line[tip] >= 0) return; const l = lines.length; let c = tip, first = tip, k = 0, fork: number | null = null; for (;;) { line[c] = l; first = c; k++; const p = parents[c][0]; if (p === undefined) break; if (line[p] >= 0) { fork = p; break; } c = p; } lines.push({ name: `l${l}`, given: "branch", tip, first, fork, join, n: k }); };
  walk(head, null); for (const t of [...tips].reverse()) walk(t, null); for (let c = n - 1; c >= 0; c--) for (const p of parents[c].slice(1)) walk(p, c);
  const oid = parents.map((_, i) => (i * 2654435761 % 4294967296).toString(16).padStart(8, "0") + i.toString(16).padStart(32, "0")).map((o) => o.slice(30) + o.slice(0, 30)), a = parents.map(() => 0);
  const s: Scene = { head, oid, sum: oid, time: parents.map((_, i) => 1e9 + i * 60), written: a, parents, lost: a, author: a, authors: ["A"], keys: ["a"], files: a, adds: a, dels: a, line, order: parents.map((_, i) => i), step: parents.map((_, i) => i), early: 0, lines };
  return { s, dag: new Dag(s, new Map([[Math.floor(n / 2), [{ name: "v1", kind: "tag", head: false }]], [head, [{ name: "main", kind: "branch", head: true }]]])) };
}
const LEVELS: Level[] = [0, 1, 2, 3], none = new Set<string>(), show = (level: Level, flip = none, scope: Uint8Array | null = null) => ({ level, flip, scope, hidden: new Set<number>() });

describe("groups in the 3D graph", () => {
  it.each([[60, 1], [400, 2], [900, 3], [900, 77]])("%i commits, seed %i: no link is invented and none is lost at any level", (n, seed) => {
    const { s, dag } = make(n, seed);
    for (const level of LEVELS) {
      const g = dag.graph(show(level)); expect(g.nodes.reduce((a, v) => a + v.members.length, 0)).toBe(n); expect(new Set(g.nodes.flatMap((v) => v.members)).size).toBe(n); expect(g.cut).toBe(0);
      const want = new Map<string, number>(); s.parents.forEach((ps, c) => ps.forEach((p) => { if (g.at[c] !== g.at[p]) { const k = `${g.at[c]}>${g.at[p]}`; want.set(k, (want.get(k) ?? 0) + 1); } }));
      expect(new Map(g.links.map((l) => [`${l.a}>${l.b}`, l.n]))).toEqual(want);
    }
    expect(dag.graph(show(0)).links.length).toBe(new Set(s.parents.flatMap((ps, c) => ps.map((p) => `${c}>${p}`))).size);
  });
  it("opens one group and leaves the rest folded", () => {
    const { dag } = make(900, 3), g = dag.graph(show(1)), b = g.nodes.find((v) => v.kind === "branch")!, open = dag.graph(show(1, new Set([b.key])));
    expect(open.byKey.has(b.key)).toBe(false); expect(open.nodes.length).toBe(g.nodes.length - 1 + b.members.length); expect(dag.resolve(b.key)!.members).toEqual(b.members);
  });
  it("counts the links that leave a part instead of redirecting them", () => {
    const { s, dag } = make(400, 2), scope = new Uint8Array(400); for (let i = 100; i < 200; i++) scope[i] = 1;
    const g = dag.graph(show(0, none, scope)); let cut = 0; s.parents.forEach((ps, c) => ps.forEach((p) => { if (scope[c] !== scope[p]) cut++; }));
    expect(g.nodes.length).toBe(100); expect(g.cut).toBe(cut); for (const l of g.links) expect(s.parents[g.nodes[l.a].seq]).toContain(g.nodes[l.b].seq);
  });
  it("finds ancestors, descendants and paths along real links", () => {
    const { s, dag } = make(400, 2), anc = dag.ancestors(399); for (let c = 0; c < 400; c++) if (anc[c]) for (const p of s.parents[c]) expect(anc[p]).toBe(1);
    const old = [...anc.keys()].find((c) => anc[c])!, path = dag.path(399, old)!; expect(path[0]).toBe(399); expect(path.at(-1)).toBe(old); for (let i = 1; i < path.length; i++) expect(s.parents[path[i - 1]]).toContain(path[i]);
    expect(dag.descendants(old)[399]).toBe(1); expect(dag.path(old, 399)).toBeNull();
  });
  it.each(["orbit", "clusters", "rope", "lanes", "helix", "people"] as Layout[])("the %s layout is the same every time and keeps parents before children", (layout) => {
    const { dag } = make(400, 2), a = dag.graph(show(1)), b = dag.graph(show(1)); dag.place(a, { layout, pauses: true, depth: 1 }); dag.place(b, { layout, pauses: true, depth: 1 }); expect(a.nodes).toEqual(b.nodes);
    for (const v of a.nodes) expect([v.x, v.y, v.z, v.r].every(Number.isFinite)).toBe(true);
    const g = dag.graph(show(0)); dag.place(g, { layout, pauses: false, depth: 1 }); if (["rope", "lanes", "people"].includes(layout)) for (const l of g.links) expect(g.nodes[l.a].x).toBeGreaterThan(g.nodes[l.b].x);
    const spots = new Set(g.nodes.map((v) => `${v.x.toFixed(2)},${v.y.toFixed(2)},${v.z.toFixed(2)}`)); expect(spots.size).toBe(400);
  });
  it.each([[38, 9], [400, 2], [900, 77]])("orbit and clusters use the space: %i commits do not stand in a row", (n, seed) => {
    const { dag } = make(n, seed); for (const layout of ["orbit", "clusters"] as Layout[]) { const g = dag.graph(show(0)); dag.place(g, { layout, pauses: false, depth: 1 }); const w = (k: "x" | "y" | "z") => Math.max(...g.nodes.map((v) => v[k])) - Math.min(...g.nodes.map((v) => v[k])); expect(Math.min(w("x"), w("z")) / Math.max(w("x"), w("z")), layout).toBeGreaterThan(0.45); expect(w("y")).toBeGreaterThan(5); }
  });
  it("in orbit, the main line moves outwards with time and curves end on their commits", () => {
    const { dag } = make(400, 2), g = dag.graph(show(0)); dag.place(g, { layout: "orbit", pauses: false, depth: 1 }); const main = dag.members(0).map((c) => g.nodes[g.at[c]]), r = main.map((v) => Math.hypot(v.x, v.z)); for (let i = 1; i < r.length; i++) expect(r[i]).toBeGreaterThan(r[i - 1]);
    for (const l of g.links) { expect((l.via?.length ?? 0) % 3).toBe(0); expect(l.via?.every(Number.isFinite) ?? true).toBe(true); } for (const v of g.nodes) expect(Math.hypot(...v.dir)).toBeCloseTo(1, 5); expect(g.marks.length).toBeGreaterThan(0);
  });
  it("groups 20,000 commits quickly", () => { const { dag } = make(20000, 5), t = performance.now(), g = dag.graph(show(3)); dag.place(g, { layout: "rope", pauses: false, depth: 1 }); expect(performance.now() - t).toBeLessThan(600); expect(g.nodes.length).toBeLessThan(20000); });
});
describe("fuzzy search", () => {
  it("prefers whole words, accepts letters in order, rejects scattered ones", () => {
    expect(score("Open Overview", "over")).toBeGreaterThan(score("Recover files", "over")); expect(score("src/parts/CommitDetail.tsx", "comdet")).toBeGreaterThan(0); expect(score("Open Graph", "xyz")).toBe(0);
    expect(score("a long sentence about nothing in particular", "asp")).toBe(0); expect(score("Start historical replay", "replay start")).toBeGreaterThan(60); expect([...hits("Graph", "gr")]).toEqual([0, 1]);
  });
});
