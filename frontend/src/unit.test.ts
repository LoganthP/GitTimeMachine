// @vitest-environment node
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Line, RepoState } from "./api";
import { hit, layout } from "./strata";

beforeAll(() => {
  const mm = () => ({ matches: false, addEventListener: () => undefined });
  vi.stubGlobal("matchMedia", mm); vi.stubGlobal("addEventListener", () => undefined);
  vi.stubGlobal("history", { state: null, replaceState: () => undefined }); vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: () => undefined });
  vi.stubGlobal("location", { pathname: "/", search: "", origin: "http://localhost" });
  vi.stubGlobal("document", { documentElement: { dataset: {} } });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined });
});
const state = (n: number): RepoState => ({ commit: "x", seq: n, total: n, bytes: 0, buried: 1, files: Array.from({ length: n }, (_, i) => [`d${i % 9}/f${i}.ts`, (i * 97) % 9000, i, i]), fossils: [["d0/gone.ts", "abc", 0, 3]] });

describe("strata layout", () => {
  it.each([3, 60, 700, 4000])("places all of %i files without overlap or overflow in width", (n) => {
    const l = layout(state(n), 900, 500, 128, (s) => n - s);
    expect(l.cells).toHaveLength(n + 1);
    for (const c of l.cells) { expect(c.x).toBeGreaterThanOrEqual(128); expect(c.x + c.w).toBeLessThanOrEqual(900.01); }
    const rows = new Map<number, typeof l.cells>();
    for (const c of l.cells) rows.set(c.y, [...(rows.get(c.y) ?? []), c]);
    for (const r of rows.values()) { r.sort((a, b) => a.x - b.x); for (let i = 1; i < r.length; i++) expect(r[i].x).toBeGreaterThanOrEqual(r[i - 1].x + r[i - 1].w); }
  });
  it("puts the oldest folder at the bottom and keeps fossils", () => {
    const l = layout(state(60), 900, 500, 128, (s) => 60 - s);
    const y = (n: string) => l.bands.find((b) => b.name === n)!.y;
    expect(y("d0")).toBeGreaterThan(y("d8"));
    const f = l.cells.find((c) => c.fossil)!;
    expect(f.path).toBe("d0/gone.ts");
    expect(hit(l, f.x + 1, f.y + 1)?.path).toBe("d0/gone.ts");
  });
  it("does not move files when a commit only touches content", () => {
    const s = state(60), a = layout(s, 900, 500, 128, (q) => 60 - q), b = layout({ ...s, files: s.files.map((f, i) => (i ? f : [f[0], f[1], f[2], 60])) }, 900, 500, 128, (q) => 60 - q, a);
    expect(b.cells.map((c) => [c.path, c.x, c.y])).toEqual(a.cells.map((c) => [c.path, c.x, c.y]));
  });
});

describe("diff rows", () => {
  const same = (n: number, at = 0): Line[] => Array.from({ length: n }, (_, i) => [" ", at + i + 1, at + i + 1, `l${at + i}`]);
  it("folds long unchanged runs and opens them", async () => {
    const { buildRows } = await import("./parts/Diff");
    const lines: Line[] = [...same(50), ["-", 51, null, "old"], ["+", null, 51, "new"], ...same(50, 51)];
    const h = Array.from({ length: 101 }, (_, i) => String(i));
    const r = buildRows(lines, true, new Set(), h, h);
    const folds = r.filter((x) => x.t === "fold");
    expect(folds.map((f) => f.t === "fold" && f.count)).toEqual([46, 46]);
    expect(r.filter((x) => x.t === "line" && x.change)).toHaveLength(1);
    expect(buildRows(lines, false, "all", h, h)).toHaveLength(102);
  });
  it("counts lines rewritten in place", async () => {
    const { modified } = await import("./parts/Diff");
    expect(modified([["-", 1, null, "a"], ["-", 2, null, "b"], ["+", null, 1, "c"], [" ", 3, 2, "x"], ["+", null, 3, "d"]])).toBe(1);
  });
});

describe("helpers", () => {
  it("keeps markup balanced on every highlighted line and escapes text", async () => {
    const { highlight } = await import("./parts/highlight");
    const h = highlight("/* a\n<b> */\nconst x = 1;", "x.ts");
    expect(h).toHaveLength(3);
    expect(h[1]).toContain("&lt;b&gt;");
    for (const l of h) expect((l.match(/<span/g) ?? []).length).toBe((l.match(/<\/span>/g) ?? []).length);
  });
  it("fills quiet months", async () => {
    const { everyMonth } = await import("./views/Overview");
    expect(everyMonth([["2023-11", 2], ["2024-02", 1]])).toEqual([["2023-11", 2], ["2023-12", 0], ["2024-01", 0], ["2024-02", 1]]);
  });
  it("draws graph lines that start and end on their commits", async () => {
    const { edgePath } = await import("./views/Graph");
    expect(edgePath([0, 0, 1, 0, 0, 1], 20, 10)).toBe("M18 10L18 30");
    const d = edgePath([0, 0, 5, 1, 2, 0], 20, 10);
    expect(d.startsWith("M18 10")).toBe(true);
    expect(d.endsWith("28 110")).toBe(true);
  });
  it("rejoins wrapped commit text but not lists", async () => {
    const { reflow } = await import("./format");
    const a = "x".repeat(60);
    expect(reflow(`${a}\nnext\n\n- one\n- two`)).toBe(`${a} next\n\n- one\n- two`);
    expect(reflow(`${a}\nSigned-off-by: A`)).toContain("\nSigned-off-by");
  });
});

describe("time instruments", () => {
  const c = (i: number, over: object = {}) => ({ oid: String(i).padStart(40, "0"), seq: i, time: 1e9 + i * 86400, summary: `c${i}`, author: "A", email: "a@x", adds: 1, dels: 0, merge: false, parents: [], ...over });
  const lives = { commits: [0, 1, 2, 3].map((i) => c(i, i === 2 ? { adds: 900 } : {})), events: [[[0, "A", 1, 0], [1, "A", 1, 0]], [[0, "M", 1, 0]], [[2, "A", 900, 0], [1, "D", 0, 1]], [[1 + 2, "A", 1, 0]]], paths: [["src/a.ts", 0, -1, -1], ["src/b.ts", 0, 2, -1], ["docs/c.md", 2, -1, -1], ["src/b.ts", 3, -1, -1]] } as never;
  it("shows exactly the files alive at each commit, including one that comes back", async () => {
    const { rings, countAt, alive } = await import("./rings");
    const R = rings(lives);
    expect([0, 1, 2, 3].map((p) => countAt(R, p))).toEqual([2, 2, 2, 3]);
    expect(R.seeds.filter((s) => alive(s, 2)).map((s) => s.path)).toEqual(["src/a.ts", "docs/c.md"]);
    for (const s of R.seeds) expect(Math.hypot(s.x, s.y)).toBeLessThanOrEqual(1);
  });
  it("finds the file under the pointer", async () => {
    const { rings, hitRings } = await import("./rings");
    const R = rings(lives), s = R.seeds[0];
    expect(hitRings(R, 1, s.x * 200, s.y * 200, 200)?.path).toBe("src/a.ts");
    expect(hitRings(R, 1, 900, 900, 200)).toBeNull();
  });
  it("chooses milestones from tags, ends and real size", async () => {
    const { milestones } = await import("./views/Theater");
    const m = milestones(lives, new Map([[c(1).oid, "v1"]]));
    expect(m.map((x) => x[0])).toEqual([0, 1, 2, 3]);
    expect(m[1][1]).toBe("Tagged v1");
  });
  it("never moves the film backwards and always ends on the last commit", async () => {
    const { at, frames, schedule } = await import("./film");
    for (const stops of [[], [{ pos: 0 }, { pos: 40 }, { pos: 99 }]]) {
      const S = schedule(100, stops, 20); let last = 0;
      for (let t = 0; t <= S.length; t += 0.05) { const p = at(S.keys, t); expect(p).toBeGreaterThanOrEqual(last - 1e-9); last = p; }
      expect(at(S.keys, S.length)).toBe(99);
      expect(S.length).toBeCloseTo(20, 0);
    }
    expect(frames(1, [], 6)).toBeGreaterThan(0);
  });
  it("puts the oldest commit nearest the centre of the constellation", async () => {
    const { spiral } = await import("./views/Constellation");
    const s = spiral(Array.from({ length: 300 }, () => 0)).map((p) => Math.hypot(p.x, p.y));
    for (let i = 1; i < s.length; i++) expect(s[i]).toBeGreaterThan(s[i - 1]);
  });
  it("gives every file a place on the architecture ring and folds large trees", async () => {
    const { ringLayout } = await import("./views/Architecture");
    const few = ringLayout(["a.ts", "src/b.ts", "src/c.ts"], new Map(), new Map());
    expect(few.nodes).toHaveLength(3); expect(few.folded).toBe(false);
    const many = ringLayout(Array.from({ length: 900 }, (_, i) => `d${i % 30}/f${i}`), new Map(), new Map());
    expect(many.folded).toBe(true); expect(many.nodes.reduce((n, x) => n + x.size, 0)).toBe(900);
  });
  it("keeps the calendar of the star map true: same day of the unit, same direction, and no two stars in one place", async () => {
    const { byTime, byOrder } = await import("./constellation"); const t0 = new Date(2025, 0, 1).getTime() / 1000, time = Array.from({ length: 500 }, (_, i) => t0 + i * 86400), s = byTime(time.map(() => 0), time);
    expect(s.unit).toBe("quarter"); const dir = (i: number) => Math.atan2(s.stars[i].y, s.stars[i].x), jan1 = 0, apr1 = 90; expect(Math.abs(dir(jan1) - dir(apr1))).toBeLessThan(0.12);
    const burst = byTime(Array(300).fill(0), Array(300).fill(t0 + 5)); expect(new Set(burst.stars.map((p) => `${Math.round(p.x / 7.4)},${Math.round(p.y / 7.4)}`)).size).toBe(300); expect(burst.crowded).toBeGreaterThan(0.5);
    for (const k of [s, byOrder(time.map((_, i) => i % 3), time)]) for (const [a, b] of [[0, 9], [40, 300]]) { const p = k.way(a, b, 0), q = k.way(a, b, 1); expect(Math.hypot(p.x - k.stars[a].x, p.y - k.stars[a].y)).toBeLessThan(0.01); expect(Math.hypot(q.x - k.stars[b].x, q.y - k.stars[b].y)).toBeLessThan(0.01); }
  });
  it("fills the architecture disc with one dot per file, inside its folder", async () => {
    const { discLayout, circles } = await import("./radial");
    for (const n of [1, 7, 60, 800, 4000]) { const files = Array.from({ length: n }, (_, i) => (i % 11 ? `d${i % 7}/e${i % 3}/f${i}.ts` : `f${i}.ts`)), d = discLayout(files); expect(new Set(d.dots.map((x) => x.path)).size).toBe(n); expect(d.arcs.reduce((a, x) => a + x.n, 0)).toBe(n); for (const x of d.dots) { const arc = d.arcs.find((a) => a.dir === x.dir)!; expect(x.a).toBeGreaterThanOrEqual(arc.a); expect(x.a).toBeLessThanOrEqual(arc.b); expect(x.r).toBeLessThanOrEqual(1.001); } expect(new Set(d.dots.map((x) => `${x.a.toFixed(5)},${x.r.toFixed(5)}`)).size).toBe(n); }
    expect(circles([["a", "b"], ["b", "c"], ["c", "a"], ["c", "d"], ["e", "f"], ["f", "e"]]).map((x) => x.sort().join(""))).toEqual(["abc", "ef"]); expect(circles([["a", "b"], ["b", "c"]])).toEqual([]);
  });
  it("magnifies near the chosen commit and keeps order", async () => {
    const { lens } = await import("./parts/Scope");
    const L = lens(5000, 500, 12), xs = Array.from({ length: 200 }, (_, i) => (typeof L === "function" ? (L as (d: number) => number)(i * 20) : (L as { x: (d: number) => number }).x(i * 20)));
    for (let i = 1; i < xs.length; i++) expect(xs[i]).toBeGreaterThanOrEqual(xs[i - 1]);
  });
});
