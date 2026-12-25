/** Draws the graph with WebGL. React decides what is shown; this class only draws it, moves the camera and reports what was pointed at. */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Cords } from "./links";
import { Spheres } from "./spheres";
import type { Graph } from "./model";

export interface Look {
  color: string[]; linkColor: string[]; ring: ("merge" | "")[]; tagged: boolean[]; head: number;
  text: { i: number; text: string; kind: "head" | "branch" | "tag" | "group" | "note"; rank: number }[];
}
export interface Mark { lit: Uint8Array | null; links: Set<number> | null; chosen: number[]; chosenLink: number | null }
export interface Paint { bg: string; text: string; dim: string; cyan: string; violet: string; amber: string; dark: boolean }
export interface Events { hover: (node: number, link: number, x: number, y: number) => void; pick: (node: number, link: number, add: boolean) => void; open: (node: number) => void; moved: (cam: string) => void; did: (what: "turn" | "pan" | "zoom" | "drag") => void; lost: () => void }
export type Preset = "home" | "along" | "side" | "top" | "end";

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), W = new THREE.Vector3(), S = new THREE.Vector3(), D3 = new THREE.Vector3(), C = new THREE.Color(), D = new THREE.Color();
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2), out = (t: number) => 1 - Math.pow(1 - t, 3), clamp = (t: number) => Math.max(0, Math.min(1, t));
/** Overshoots a little and comes to rest, like something with weight. */
const settle = (t: number) => { const c = 1.15, u = t - 1; return t >= 1 ? 1 : 1 + (c + 1) * u * u * u + c * u * u; };
const BEADS = 60;

export class Engine {
  private r: THREE.WebGLRenderer; private scene = new THREE.Scene(); private cam = new THREE.PerspectiveCamera(42, 1, 1, 60000); private ctl: OrbitControls;
  private balls?: Spheres; private ballMat = Spheres.material(); private rings?: THREE.InstancedMesh; private gems?: THREE.InstancedMesh; private arrows?: THREE.InstancedMesh; private beads?: Spheres; private cords = new Cords();
  private halos: THREE.Sprite[] = []; private over: THREE.Sprite; private headRing: THREE.Mesh; private sparks: { m: THREE.Mesh; link: number; t: number }[] = [];
  private g: Graph | null = null; private look: Look | null = null; private mark: Mark = { lit: null, links: null, chosen: [], chosenLink: null }; private paint!: Paint;
  private pos = new Float32Array(); private from = new Float32Array(); private size = new Float32Array(); private size0 = new Float32Array();
  /** The curve of each link: where it starts in `pts` and `tan`, how many pieces it has, how long it is. */
  private pts3 = new Float32Array(); private tan3 = new Float32Array(); private start = new Int32Array(); private parts = new Uint8Array(); private lens = new Float32Array(); private carrier = new Int32Array(); private bead: { i: number; at: number; n: number }[] = [];
  private move: { t0: number; ms: number } | null = null; private fly: { t0: number; ms: number; p0: THREE.Vector3; p1: THREE.Vector3; q0: THREE.Vector3; q1: THREE.Vector3; done?: () => void } | null = null;
  private born: Float32Array | null = null; private clock = Infinity; private ramp = 1; private intro: { t0: number; ms: number; born: Float32Array } | null = null; private coast: { t0: number; a: number; b: number; r: number } | null = null; private waves: { m: THREE.Sprite; i: number; t: number }[] = []; private hoverNode = -1; private hoverLink = -1; private linkMode: "all" | "chosen" | "none" = "all"; private labels: "names" | "messages" | "none" = "names";
  private raf = 0; private dirty = true; private geo = true; private wire = true; private texts = true; private idle = 0; private slow = 0; private flowing = true; private wide = false; private tints = true; private pool: HTMLDivElement[] = []; private dead = false; private follow = -1; private last = 0;
  private force: { v: Float32Array; heat: number } | null = null; private drag: { i: number; plane: THREE.Plane } | null = null; private down: { x: number; y: number; id: number; moved: boolean; touch: boolean } | null = null; private tap: { n: number; t: number; x: number; y: number } | null = null;
  private pts = new Set<number>(); private abort = new AbortController(); private see: ResizeObserver; private stopPick = 0; private ballColors: THREE.Color[] = [];
  /** Whether light runs along the links while nothing else happens. It pauses by itself on machines that draw too slowly for it. */
  flow = true; still = false; frameMs = 0; onFrame: (() => void) | null = null;

  constructor(private cv: HTMLCanvasElement, private names: HTMLElement, private on: Events) {
    this.r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, powerPreference: "high-performance", preserveDrawingBuffer: false });
    this.r.setPixelRatio(Math.min(2, devicePixelRatio || 1)); this.r.toneMapping = THREE.NoToneMapping;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x20242c, 0.8)); const key = new THREE.DirectionalLight(0xffffff, 1.45); key.position.set(-0.5, 1, 0.8); this.scene.add(key);
    this.cam.position.set(200, 90, 260); this.ctl = new OrbitControls(this.cam, cv);
    Object.assign(this.ctl, { enableDamping: true, dampingFactor: 0.12, rotateSpeed: 0.75, zoomSpeed: 0.9, zoomToCursor: true, screenSpacePanning: true, minDistance: 14, maxDistance: 9000 });
    this.ctl.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
    let was = { a: 0, d: 0, t: new THREE.Vector3() };
    this.ctl.addEventListener("start", () => { this.fly = null; this.follow = -1; was = { a: this.ctl.getAzimuthalAngle() + this.ctl.getPolarAngle(), d: this.ctl.getDistance(), t: this.ctl.target.clone() }; });
    this.ctl.addEventListener("change", () => { this.dirty = this.texts = true; });
    this.ctl.addEventListener("end", () => { const a = this.ctl.getAzimuthalAngle() + this.ctl.getPolarAngle(), d = this.ctl.getDistance(); if (Math.abs(d / was.d - 1) > 0.01) this.on.did("zoom"); else if (this.ctl.target.distanceTo(was.t) > 0.5) this.on.did("pan"); else if (Math.abs(a - was.a) > 0.01) this.on.did("turn"); this.on.moved(this.camera()); });
    this.scene.add(this.cords.mesh);
    this.over = this.halo(); this.over.visible = false; this.scene.add(this.over);
    this.headRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.07, 10, 48), new THREE.MeshBasicMaterial()); this.headRing.visible = false; this.scene.add(this.headRing);
    const s = { signal: this.abort.signal };
    cv.addEventListener("pointerdown", this.press, { ...s, capture: true }); cv.addEventListener("pointermove", this.track, s); cv.addEventListener("pointerup", this.release, s); cv.addEventListener("pointercancel", this.release, s);
    cv.addEventListener("pointerleave", () => this.hover(-1, -1, 0, 0), s); cv.addEventListener("contextmenu", (e) => e.preventDefault(), s);
    cv.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.on.lost(); }, s);
    this.see = new ResizeObserver(() => this.fit()); this.see.observe(cv.parentElement!); this.fit();
    this.raf = requestAnimationFrame(this.tick);
  }
  dispose() {
    this.dead = true; cancelAnimationFrame(this.raf); this.abort.abort(); this.see.disconnect(); this.ctl.dispose(); this.pool.forEach((d) => d.remove()); this.pool = [];
    this.scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); const t = m.material as THREE.Material | undefined; if (t) { (t as THREE.SpriteMaterial).map?.dispose(); t.dispose(); } if (o instanceof THREE.InstancedMesh) o.dispose(); });
    this.cords.dispose(); this.ballMat.dispose(); this.r.renderLists.dispose(); this.r.dispose(); this.r.forceContextLoss();
  }
  get memory() { return this.r.info.memory; }

  // ---------- what to draw ----------
  setPaint(p: Paint) {
    this.paint = p; this.scene.fog = new THREE.Fog(p.bg, 400, 4000); this.cords.u.uDark.value = p.dark; this.ballMat.uniforms.uDark.value = p.dark; (this.ballMat.uniforms.uBg.value as THREE.Color).set(p.bg);
    for (const s of [...this.halos, this.over]) (s.material as THREE.SpriteMaterial).blending = p.dark ? THREE.AdditiveBlending : THREE.NormalBlending;
    (this.headRing.material as THREE.MeshBasicMaterial).color.set(p.cyan); (this.over.material as THREE.SpriteMaterial).color.set(p.text); this.tints = this.dirty = true;
  }
  /** Shows a graph. Things that were there glide to their new place; things that open come out of the group they were in. */
  setGraph(g: Graph, look: Look, origin?: (key: string) => string | undefined) {
    const old = this.g, oldPos = this.pos, n = g.nodes.length, first = !old, same = old && old.nodes.length === n && old.nodes.every((v, i) => v.key === g.nodes[i].key);
    this.g = g; this.look = look; this.hoverNode = this.hoverLink = -1; this.over.visible = false; this.force = null;
    this.pos = new Float32Array(n * 3); this.from = new Float32Array(n * 3); this.size = new Float32Array(n); this.size0 = new Float32Array(n);
    g.nodes.forEach((v, i) => {
      let j = old?.byKey.get(v.key); const here = j !== undefined; if (j === undefined && old) { const k = origin?.(v.key); if (k) j = old.byKey.get(k); }
      this.from.set(j !== undefined ? [oldPos[j * 3], oldPos[j * 3 + 1], oldPos[j * 3 + 2]] : [v.x, v.y, v.z], i * 3); this.size0[i] = here || first ? v.r : 0; this.size[i] = v.r;
    });
    if (!same || first) this.build();
    this.shape();
    this.move = this.still || first || n > 9000 ? null : { t0: performance.now(), ms: 900 };
    this.pos.set(this.move ? this.from : g.nodes.flatMap((v) => [v.x, v.y, v.z])); this.geo = this.tints = this.wire = this.texts = this.dirty = true;
  }
  /** Lets the history grow once from its first commit, while the camera swings into place. */
  reveal(ms = 2000, swing = true) {
    if (this.still || !this.g) return; if (swing) { const q = (this.fly?.q1 ?? this.ctl.target).clone(), p = (this.fly?.p1 ?? this.cam.position).clone(), d = p.clone().sub(q); this.ctl.target.copy(q); this.cam.position.copy(q).add(d.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.62).multiplyScalar(1.22)); this.go(p, q, ms); }
    if (this.g.nodes.length > 9000 || this.born) return; const g = this.g, n = g.nodes.length, order = g.nodes.map((_, i) => i).sort((a, b) => g.nodes[a].born - g.nodes[b].born), born = new Float32Array(n); order.forEach((i, k) => { born[i] = k; });
    this.ramp = Math.max(1, n * 0.14); this.intro = { t0: performance.now(), ms: Math.min(ms, 700 + n * 40), born }; this.born = born; this.clock = -this.ramp; this.wire = this.geo = this.dirty = true;
  }
  setLook(look: Look) { this.look = look; this.tints = this.dirty = this.geo = this.wire = this.texts = true; }
  setMark(m: Mark) { this.mark = m; this.tints = this.dirty = this.geo = this.wire = this.texts = true; }
  setLinks(mode: Engine["linkMode"], thick: number) { this.linkMode = mode; this.cords.u.uThick.value = thick; this.tints = this.dirty = this.geo = this.wire = true; }
  setLabels(l: Engine["labels"]) { this.labels = l; this.texts = this.dirty = true; }
  /** `born` is the step at which each node appears, `clock` the present. Infinity shows everything. */
  setClock(born: Float32Array | null, clock: number, sparks: number[] = [], ramp = 0) {
    if (ramp && !this.still) clock -= ramp - 1;
    if (this.intro && !born) return; if (born !== this.born) this.wire = true; this.intro = null; this.coast = !ramp && !this.still && this.ramp > 1 && born && born === this.born ? { t0: performance.now(), a: this.clock, b: clock, r: this.ramp } : null; this.ramp = this.coast ? this.ramp : Math.max(1, this.still ? 1 : ramp); this.born = born; this.clock = this.coast ? this.clock : clock; this.geo = this.texts = this.dirty = true; if (this.still) return;
    for (const l of sparks.slice(0, 6)) { if (this.sparks.length > 24) break; const m = new THREE.Mesh(new THREE.SphereGeometry(1.5, 12, 8), new THREE.MeshBasicMaterial({ color: this.paint.violet })); this.scene.add(m); this.sparks.push({ m, link: l, t: performance.now() }); }
  }

  private build() {
    for (const m of [this.rings, this.gems, this.arrows]) if (m) { this.scene.remove(m); m.geometry.dispose(); if (m instanceof THREE.InstancedMesh) { (m.material as THREE.Material).dispose(); m.dispose(); } }
    const n = Math.max(1, this.g!.nodes.length), L = Math.max(1, this.g!.links.length);
    const mat = () => new THREE.MeshLambertMaterial();
    const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, count: number) => { const x = new THREE.InstancedMesh(geo, m, count); x.frustumCulled = false; x.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3); this.scene.add(x); return x; };
    for (const b of [this.balls, this.beads]) if (b) { this.scene.remove(b.mesh); b.dispose(); } this.balls = new Spheres(n, this.ballMat); this.scene.add(this.balls.mesh); this.rings = mesh(new THREE.TorusGeometry(1.75, 0.16, n > 600 ? 5 : 8, n > 600 ? 18 : 36), mat(), n); this.gems = mesh(new THREE.OctahedronGeometry(1.5), mat(), n); this.arrows = mesh(new THREE.ConeGeometry(0.9, 2.6, n > 3000 ? 5 : 12), new THREE.MeshBasicMaterial(), L);
    // A group is a seed head: a dark core with one seed for each of its commits, up to sixty.
    this.bead = []; let nb = 0; this.g!.nodes.forEach((v, i) => { if (v.kind === "commit") return; const c = Math.min(BEADS, v.members.length); this.bead.push({ i, at: nb, n: c }); nb += c; });
    this.beads = new Spheres(nb, this.ballMat); this.scene.add(this.beads.mesh);
    this.ballColors = Array.from({ length: n }, () => new THREE.Color());
  }
  /** Works out the curve of every link for the place its commits are going to. */
  private shape() {
    const g = this.g!, L = g.links.length; this.start = new Int32Array(L + 1); this.parts = new Uint8Array(L); this.lens = new Float32Array(L); this.carrier = new Int32Array(g.nodes.length).fill(-1); let n = 0;
    g.links.forEach((l, i) => { this.start[i] = n; this.parts[i] = (l.via?.length ?? 0) / 3 + 1; n += this.parts[i] + 1; if (l.first && this.carrier[l.a] < 0) this.carrier[l.a] = i; }); this.start[L] = n; const P = (this.pts3 = new Float32Array(n * 3)), T = (this.tan3 = new Float32Array(n * 3));
    g.links.forEach((l, i) => {
      const a = g.nodes[l.a], b = g.nodes[l.b], o = this.start[i] * 3, m = this.parts[i], all = [b.x, b.y, b.z, ...(l.via ?? []), a.x, a.y, a.z]; P.set(all, o); let len = 0;
      const gap = (k: number) => Math.hypot(all[k * 3 + 3] - all[k * 3], all[k * 3 + 4] - all[k * 3 + 1], all[k * 3 + 5] - all[k * 3 + 2]); for (let k = 0; k < m; k++) len += gap(k); this.lens[i] = len || 1;
      for (let k = 0; k <= m; k++) { const q = k * 3; if (k && k < m) for (let c = 0; c < 3; c++) T[o + q + c] = (all[q + 3 + c] - all[q - 3 + c]) * 0.5; else { const d = k ? a.dir : b.dir, w = gap(k ? m - 1 : 0); for (let c = 0; c < 3; c++) T[o + q + c] = d[c] * Math.min(w, 40 + w * 0.55); } }
    });
    this.cords.room(n - L);
  }
  private free(link: number) { return !!this.force && link >= 0; }
  /** A point on a link, 0 at the parent and 1 at the child. While commits are on the move, the curve goes along with both ends. */
  private along(link: number, t: number, v: THREE.Vector3) {
    const l = this.g!.links[link], p = this.pos, a = l.a * 3, b = l.b * 3; if (this.free(link)) return v.set(p[b] + (p[a] - p[b]) * t, p[b + 1] + (p[a + 1] - p[b + 1]) * t, p[b + 2] + (p[a + 2] - p[b + 2]) * t);
    const m = this.parts[link], k = Math.min(m - 1, Math.floor(t * m)), o = (this.start[link] + k) * 3, u = t * m - k, w = 1 - u, h0 = (1 + 2 * u) * w * w, h1 = u * w * w, h2 = u * u * (3 - 2 * u), h3 = -u * u * w, P = this.pts3, T = this.tan3, A = this.g!.nodes[l.a], B = this.g!.nodes[l.b];
    const c = (i: number, da: number, db: number) => h0 * P[o + i] + h1 * T[o + i] + h2 * P[o + 3 + i] + h3 * T[o + 3 + i] + db + (da - db) * t;
    return v.set(c(0, p[a] - A.x, p[b] - B.x), c(1, p[a + 1] - A.y, p[b + 1] - B.y), c(2, p[a + 2] - A.z, p[b + 2] - B.z));
  }
  private wires() {
    const g = this.g!, p = this.pos, C2 = this.cords, m = this.mark, P = this.pts3, T = this.tan3, c0 = new THREE.Color(), c1 = new THREE.Color(), hot = (i: number) => (i === m.chosenLink || i === this.hoverLink || m.links?.has(i) ? 1 : m.lit ? -1 : 0); C2.begin();
    // Faded links first, lit ones last, so that the lit ones lie on top.
    for (const pass of [-1, 0, 1]) g.links.forEach((l, i) => {
      const h = hot(i); if (h !== pass || this.hides(i)) return; c0.copy(this.linkTone(i, 0)); c1.copy(this.linkTone(i, 1)); const a = l.a * 3, b = l.b * 3, A = g.nodes[l.a], B = g.nodes[l.b], born = this.born ? this.born[l.a] : -1e9, wide = (A.line === B.line && !A.line ? 0.82 : l.first ? 0.62 : 0.5) * (1 + Math.min(1.1, Math.log2(l.n) * 0.28)), n = this.parts[i];
      if (this.free(i)) { const x = [p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]]; C2.put([p[b], p[b + 1], p[b + 2]], x, [p[a], p[a + 1], p[a + 2]], x, 0, 1, Math.hypot(x[0], x[1], x[2]), born, c0, c1, wide, h); return; }
      const da = [p[a] - A.x, p[a + 1] - A.y, p[a + 2] - A.z], db = [p[b] - B.x, p[b + 1] - B.y, p[b + 2] - B.z], q = (o: number, s: number) => [0, 1, 2].map((c) => P[o + c] + db[c] + (da[c] - db[c]) * s), tn = (o: number) => [0, 1, 2].map((c) => T[o + c] + (da[c] - db[c]) / n);
      for (let k = 0; k < n; k++) { const o = (this.start[i] + k) * 3; C2.put(q(o, k / n), tn(o), q(o + 3, (k + 1) / n), tn(o + 3), k / n, (k + 1) / n, this.lens[i], born, c0, c1, wide, h); }
    });
    C2.end();
  }
  private grown = (i: number) => (this.born ? out(clamp((this.clock - this.born[i]) / this.ramp + 1)) : 1);
  /** Where a commit is drawn. A new one comes out along its link from its parent. */
  private spot(i: number, v: THREE.Vector3) { const g = this.born ? clamp((this.clock - this.born[i]) / this.ramp + 1) : 1, l = this.carrier[i]; return g < 1 && g > 0 && l >= 0 && !this.force ? this.along(l, 1 - Math.pow(1 - g, 2), v) : v.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]); }

  private shapes(k: number) {
    const g = this.g!, L = this.look!, n = g.nodes.length, balls = this.balls!, rings = this.rings!, gems = this.gems!, lit = this.mark.lit;
    let nr = 0, ng = 0; Q.identity();
    for (let i = 0; i < n; i++) {
      const s = (this.size0[i] + (this.size[i] - this.size0[i]) * k) * this.grown(i) * (lit && !lit[i] ? 0.72 : 1); this.spot(i, V); const group = g.nodes[i].kind !== "commit";
      balls.set(i, V.x, V.y, V.z, group ? s * 0.8 : s); S.setScalar(Math.max(0.0001, s));
      if (L.ring[i] === "merge") { const d = g.nodes[i].dir; Q.setFromUnitVectors(W.set(0, 0, 1), D3.set(d[0], d[1], d[2])); rings.setMatrixAt(nr, M.compose(V, Q, S)); rings.setColorAt(nr++, this.tone(this.paint.violet, i)); Q.identity(); }
      if (L.tagged[i]) { V.y += this.size[i] + 4.2; gems.setMatrixAt(ng, M.compose(V, Q, S.setScalar(Math.max(0.0001, this.grown(i))))); gems.setColorAt(ng++, this.tone(this.paint.amber, i)); }
    }
    balls.moved(); rings.count = nr; gems.count = ng; for (const m of [rings, gems]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    // Seeds sit on the sphere of their group, oldest at the bottom.
    const K = this.beads!; for (const b of this.bead) { const i = b.i, s = (this.size0[i] + (this.size[i] - this.size0[i]) * k) * this.grown(i) * (lit && !lit[i] ? 0.72 : 1); this.spot(i, V); const r = Math.max(0.0001, Math.min(s * 0.36, (s * 1.55) / Math.sqrt(b.n))); for (let j = 0; j < b.n; j++) { const y = b.n > 1 ? -1 + (2 * (j + 0.5)) / b.n : 0, q = Math.sqrt(1 - y * y), a = j * 2.39996; K.set(b.at + j, V.x + Math.cos(a) * q * s * 0.86, V.y + y * s * 0.86, V.z + Math.sin(a) * q * s * 0.86, r); } }
    K.moved();
    // Arrows point from child to parent, on the links that matter now.
    const e = new THREE.Vector3(), f = new THREE.Vector3(); let na = 0; const all = g.links.length <= 1200 && !this.runs;
    g.links.forEach((l, i) => { if (this.hides(i) || (this.born && this.clock < this.born[l.a]) || !(all || this.mark.links?.has(i))) return; this.along(i, 0.46, e); this.along(i, 0.54, f); W.copy(e).sub(f); if (W.lengthSq() < 1e-6) return; Q.setFromUnitVectors(V.set(0, 1, 0), W.normalize()); const hot = this.mark.links?.has(i); this.arrows!.setMatrixAt(na, M.compose(e.add(f).multiplyScalar(0.5), Q, S.setScalar(hot ? 1.15 : 0.85))); this.arrows!.setColorAt(na++, this.linkTone(i, 1)); });
    Q.identity(); this.arrows!.count = na; this.arrows!.instanceMatrix.needsUpdate = true; if (this.arrows!.instanceColor) this.arrows!.instanceColor.needsUpdate = true;
  }
  private get runs() { return this.flow && this.flowing && !this.still; }
  private hides = (i: number) => this.linkMode === "none" || (this.linkMode === "chosen" && !this.mark.links?.has(i));
  private tone(color: string, i: number) { C.set(color); if (this.mark.lit && !this.mark.lit[i]) C.lerp(D.set(this.paint.bg), this.paint.dark ? 0.76 : 0.62); return C; }
  private linkTone(i: number, _end: 0 | 1) { const m = this.mark; if (i === m.chosenLink || i === this.hoverLink) return C.set(this.paint.cyan); return C.set(this.look!.linkColor[i]); }
  private colours() {
    const n = this.g!.nodes.length; for (let i = 0; i < n; i++) this.balls!.tint(i, this.ballColors[i].copy(this.tone(this.look!.color[i], i))); 
    const dark = new THREE.Color(this.paint.dark ? "#000" : "#fff"); for (const b of this.bead) { const c = this.ballColors[b.i]; this.balls!.tint(b.i, C.copy(c).lerp(dark, 0.55)); for (let j = 0; j < b.n; j++) this.beads!.tint(b.at + j, C.copy(c).lerp(dark, (this.paint.dark ? 0.3 : 0.14) * (1 - j / b.n))); } this.balls!.tinted(); this.beads!.tinted();
  }
  private halo() {
    const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d")!, gr = x.createRadialGradient(64, 64, 20, 64, 64, 64); gr.addColorStop(0, "rgba(255,255,255,0.32)"); gr.addColorStop(0.45, "rgba(255,255,255,0.13)"); gr.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = gr; x.fillRect(0, 0, 128, 128); x.strokeStyle = "#fff"; x.lineWidth = 5; x.beginPath(); x.arc(64, 64, 34, 0, 7); x.stroke();
    return new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false, depthWrite: false, fog: false }));
  }
  private marks(now: number) {
    const ch = this.mark.chosen.slice(0, 60); while (this.halos.length < ch.length) { const h = this.halo(); (h.material as THREE.SpriteMaterial).blending = this.paint.dark ? THREE.AdditiveBlending : THREE.NormalBlending; h.userData.t = now; h.userData.i = -1; this.scene.add(h); this.halos.push(h); }
    let busy = false;
    this.halos.forEach((h, k) => { const i = ch[k]; h.visible = i !== undefined && this.grown(i) > 0.05; if (!h.visible) { h.userData.i = -1; return; } if (h.userData.i !== i) { h.userData.i = i; h.userData.t = now; } const t = this.still ? 1 : clamp((now - h.userData.t) / 320); if (t < 1) busy = true; (h.material as THREE.SpriteMaterial).color.set(this.paint.cyan); h.position.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]); h.scale.setScalar((Math.max(this.size[i], 2.4) * 2 + 3) * 1.95 * (1 + 0.8 * (1 - out(t)))); this.spot(i, h.position); });
    const o = this.hoverNode; this.over.visible = o >= 0; if (o >= 0) { this.over.position.set(this.pos[o * 3], this.pos[o * 3 + 1], this.pos[o * 3 + 2]); this.over.scale.setScalar((Math.max(this.size[o], 2.4) * 2 + 2) * 1.95); }
    this.waves = this.waves.filter((w) => { const t = (now - w.t) / 900; if (t >= 1 || !this.g!.nodes[w.i]) { this.scene.remove(w.m); w.m.material.map?.dispose(); w.m.material.dispose(); return false; } this.spot(w.i, w.m.position); w.m.scale.setScalar((this.size[w.i] + 4) * (2 + out(t) * 5)); w.m.material.opacity = 1 - t; busy = true; return true; });
    const h = this.look?.head ?? -1; this.headRing.visible = h >= 0 && this.grown(h) > 0.05; if (h >= 0) { this.headRing.position.set(this.pos[h * 3], this.pos[h * 3 + 1], this.pos[h * 3 + 2]); this.headRing.scale.setScalar((this.size[h] + 2.6) * (this.runs ? 1 + 0.06 * Math.sin(now / 520) : 1)); this.spot(h, this.headRing.position); this.headRing.quaternion.copy(this.cam.quaternion); }
    this.sparks = this.sparks.filter((s) => { const t = (now - s.t) / 700; if (t >= 1 || !this.g!.links[s.link]) { const l = this.g!.links[s.link]; if (l) this.wave(l.a); this.scene.remove(s.m); s.m.geometry.dispose(); (s.m.material as THREE.Material).dispose(); return false; } this.along(s.link, out(t), s.m.position); s.m.scale.setScalar(1 + Math.sin(t * Math.PI) * 0.9); busy = true; return true; });
    return busy;
  }
  /** A ring that spreads from a merge when its second line has arrived. */
  private wave(i: number) { if (this.waves.length > 10) return; const m = this.halo(); m.material.color.set(this.paint.violet); m.material.blending = this.paint.dark ? THREE.AdditiveBlending : THREE.NormalBlending; this.scene.add(m); this.waves.push({ m, i, t: performance.now() }); }

  // ---------- the loop: draws only when something changed ----------
  private tick = (now: number) => {
    if (this.dead) return; this.raf = requestAnimationFrame(this.tick);
    const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now; if (!this.g || !this.paint || !this.look) return;
    let k = 1;
    if (this.intro) { const t = clamp((now - this.intro.t0) / this.intro.ms), n = this.g.nodes.length; this.clock = -this.ramp + (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2) * (n + this.ramp); if (t >= 1) { this.intro = null; this.born = null; this.clock = Infinity; this.ramp = 1; this.wire = true; } this.geo = this.texts = this.dirty = true; }
    if (this.coast) { const c = this.coast, t = clamp((now - c.t0) / 320); this.clock = c.a + (c.b - c.a) * t; this.ramp = c.r + (1 - c.r) * t; if (t >= 1) this.coast = null; this.geo = this.texts = this.dirty = true; }
    if (this.move) { const t = clamp((now - this.move.t0) / this.move.ms); k = settle(t); this.g.nodes.forEach((v, i) => { const f = this.from; this.pos[i * 3] = f[i * 3] + (v.x - f[i * 3]) * k; this.pos[i * 3 + 1] = f[i * 3 + 1] + (v.y - f[i * 3 + 1]) * k; this.pos[i * 3 + 2] = f[i * 3 + 2] + (v.z - f[i * 3 + 2]) * k; }); if (t >= 1) { this.move = null; this.size0.set(this.size); k = 1; } this.geo = this.wire = this.texts = this.dirty = true; }
    if (this.force && (this.force.heat > 0.015 || this.drag)) { this.simulate(); this.geo = this.wire = this.texts = this.dirty = true; }
    if (this.fly) { const f = this.fly, t = clamp((now - f.t0) / f.ms), e = ease(t); this.cam.position.lerpVectors(f.p0, f.p1, e); this.ctl.target.lerpVectors(f.q0, f.q1, e); if (t >= 1) { this.fly = null; f.done?.(); this.on.moved(this.camera()); } this.dirty = true; }
    else if (this.follow >= 0 && this.wide) this.widen(dt);
    else if (this.follow >= 0) { const i = this.follow * 3; V.set(this.pos[i], this.pos[i + 1], this.pos[i + 2]).sub(this.ctl.target); if (V.lengthSq() > 0.5) { V.multiplyScalar(1 - Math.exp(-dt * 2.6)); this.ctl.target.add(V); this.cam.position.add(V); this.dirty = true; } }
    if (this.ctl.update()) this.dirty = true;
    const busy = this.dirty || this.sparks.length > 0 || this.waves.length > 0;
    if (!busy) { // Only the light on the links moves: half the pictures are enough, and none if even that is too much work.
      if (!this.runs || document.hidden || now - this.idle < 30) return; const gap = now - this.idle; if (gap < 1000 && this.idle) { this.slow = this.slow * 0.94 + gap * 0.06; if (this.slow > 90) { this.flowing = false; this.geo = this.dirty = true; } }
    }
    this.idle = now; const t0 = performance.now(), moved = this.dirty; this.dirty = false; const u = this.cords.u; u.uTime.value = (now / 1000) % 600; u.uFlow.value = this.runs ? 1 : 0; u.uClock.value = this.born ? this.clock : 1e9; u.uRamp.value = this.ramp;
    if (this.tints) { this.colours(); this.tints = false; this.geo = this.wire = true; } if (this.wire) { this.wires(); this.wire = false; } if (this.geo) { this.shapes(k); this.geo = false; }
    if (this.marks(now)) this.dirty = true;
    const d = this.ctl.getDistance(), fog = this.scene.fog as THREE.Fog; fog.near = Math.max(120, d * 1.1); fog.far = Math.max(1600, d * 6); this.cam.near = Math.max(0.5, d / 400); this.cam.far = Math.max(20000, d * 14); this.cam.updateProjectionMatrix(); for (const x of [u, this.ballMat.uniforms]) { x.uNear.value = fog.near * 1.2; x.uFar.value = fog.far; } u.uPixel.value = Math.tan((this.cam.fov * Math.PI) / 360) / Math.max(1, this.cv.clientHeight) * 1.5;
    this.r.render(this.scene, this.cam); if (moved || this.texts) { this.write(); this.texts = false; this.onFrame?.(); } this.frameMs = this.frameMs * 0.8 + (performance.now() - t0) * 0.2;
  };
  /** Nothing is on its way any more: no growth, no gliding commits, no flying camera. */
  get resting() { return !this.intro && !this.coast && !this.move && !this.fly && !(this.force && this.force.heat > 0.1); }
  get running() { return this.runs; }
  private project(i: number, v = V) { v.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]).project(this.cam); return v; }
  /** Where a node is on the page, or with "child.parent" the middle of their link. For tests and for tools that point at it. */
  locate(key: string) {
    if (key.includes(".") && this.g) { const [a, b] = key.split(".").map((k) => this.g!.byKey.get(k)), l = this.g.links.findIndex((x) => x.a === a && x.b === b); if (l < 0) return null; this.cam.updateMatrixWorld(); const v = this.along(l, 0.5, new THREE.Vector3()).project(this.cam), r = this.cv.getBoundingClientRect(); return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height }; }
    const i = this.g?.byKey.get(key); if (i === undefined) return null; this.cam.updateMatrixWorld(); const v = this.project(i), b = this.cv.getBoundingClientRect(); return v.z > 1 ? null : { x: b.left + ((v.x + 1) / 2) * b.width, y: b.top + ((1 - v.y) / 2) * b.height }; }
  private write() {
    const w = this.cv.clientWidth, h = this.cv.clientHeight, L = this.look!, g = this.g!, want = new Map<number, { text: string; kind: string; rank: number }>(), f = h / (2 * Math.tan((this.cam.fov * Math.PI) / 360));
    if (this.labels !== "none") for (const t of L.text) if ((t.kind !== "note" || this.labels === "messages") && this.grown(t.i) > 0.4 && (!this.mark.lit || this.mark.lit[t.i])) { const o = want.get(t.i); if (!o) want.set(t.i, { text: t.text, kind: t.kind, rank: t.rank }); else { o.text += t.kind === "note" ? "" : `, ${t.text}`; } }
    const cam = this.cam.position, spot = (v: THREE.Vector3) => { const d = v.distanceTo(cam); v.project(this.cam); return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, z: v.z, d }; };
    const list = [...want].map(([i, t]) => ({ i, ...t, ...spot(V.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2])) }));
    if (this.labels !== "none" && !this.move && !this.force) for (const m of g.marks) if (this.grown(m.i) > 0.4) list.push({ i: -1, text: m.text, kind: "time", rank: 3.5, ...spot(V.set(m.x, m.y, m.z)) });
    const shown = list.filter((t) => t.z < 1 && t.x > -20 && t.x < w + 20 && t.y > 0 && t.y < h && (t.kind !== "note" || t.d < 420)).sort((a, b) => a.rank - b.rank || a.d - b.d);
    // Where commits stand, on a coarse grid, so that names go where there is room.
    const cell = 14, cols = Math.ceil(w / cell) + 1, full = new Uint8Array(cols * (Math.ceil(h / cell) + 1)), rows = full.length / cols; if (g.nodes.length < 4000) for (let i = 0; i < g.nodes.length; i++) { if (this.grown(i) < 0.3) continue; const q = spot(V.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2])); if (q.z > 1) continue; const e = Math.max(2, (this.size[i] / q.d) * f); for (let y = Math.max(0, Math.floor((q.y - e) / cell)); y <= Math.min(rows - 1, Math.floor((q.y + e) / cell)); y++) for (let x = Math.max(0, Math.floor((q.x - e) / cell)); x <= Math.min(cols - 1, Math.floor((q.x + e) / cell)); x++) full[y * cols + x] = 1; }
    const used: [number, number, number][] = []; let k = 0;
    for (const t of shown) {
      if (k >= (g.nodes.length > 120 ? 30 : 48)) break; const text = t.text.length > 34 ? `${t.text.slice(0, 33)}…` : t.text, px = t.i < 0 ? 0 : (this.size[t.i] / t.d) * f, wd = text.length * 6.7 + 8; let best: [number, number] | null = null, cost = Infinity;
      for (const [x, y, c] of t.i < 0 ? [[t.x - wd / 2, t.y, 0]] : [[t.x + px + 8, t.y, 0], [t.x - px - 6 - wd, t.y, 1], [t.x - wd / 2, t.y - px - 14, 1.5], [t.x - wd / 2, t.y + px + 14, 1.5], [t.x + px + 5, t.y - px - 9, 0.6], [t.x + px + 5, t.y + px + 9, 0.6]]) {
        if (used.some((u) => Math.abs(u[1] - y) < 17 && x < u[0] + u[2] && u[0] < x + wd)) continue; let n = c + (x < 4 || x + wd > w - 4 ? 6 : 0); const row = Math.floor(y / cell); if (row >= 0 && row < rows) for (let q = Math.max(0, Math.floor(x / cell)); q <= Math.min(cols - 1, Math.floor((x + wd) / cell)); q++) n += full[row * cols + q]; if (n < cost) { cost = n; best = [x, y]; }
      }
      if (!best || (cost > 5 && t.rank > 1.5)) continue; const [x, y] = best; used.push([x, y, wd]); let d = this.pool[k]; if (!d) { d = document.createElement("div"); this.names.append(d); this.pool.push(d); } d.className = `obs-label ${t.kind}`; if (d.textContent !== text) d.textContent = text; d.style.transform = `translate(${x.toFixed(1)}px, ${(y - 9).toFixed(1)}px)`; d.style.opacity = String(Math.max(t.kind === "time" ? 0.7 : 0.45, Math.min(1, 1.6 - t.d / (this.ctl.getDistance() * 4)))); d.style.display = ""; k++;
    }
    for (; k < this.pool.length; k++) this.pool[k].style.display = "none";
  }

  // ---------- pointing ----------
  private hit(x: number, y: number, reach: number): [number, number] {
    const w = this.cv.clientWidth, h = this.cv.clientHeight, f = h / (2 * Math.tan((this.cam.fov * Math.PI) / 360)); let best = -1, bd = Infinity;
    for (let i = 0; i < this.g!.nodes.length; i++) { if (this.grown(i) < 0.3) continue; const v = this.project(i); if (v.z > 1 || v.x < -1.1 || v.x > 1.1 || v.y < -1.1 || v.y > 1.1) continue; const depth = W.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]).distanceTo(this.cam.position), r = Math.max(reach, (this.size[i] / depth) * f + 2), dx = ((v.x + 1) / 2) * w - x, dy = ((1 - v.y) / 2) * h - y, d = Math.hypot(dx, dy); if (d < r) { const score = d / r + depth / 1e5; if (score < bd) { bd = score; best = i; } } }
    if (best >= 0 || this.g!.links.length > 6000) return [best, -1];
    let link = -1, ld = reach * 0.7; const p = new THREE.Vector3(), q = new THREE.Vector3();
    this.g!.links.forEach((l, i) => { if (this.hides(i) || (this.born && this.clock < this.born[l.a])) return; const of = this.free(i) ? 1 : Math.min(28, this.parts[i] * 5 + 3); this.along(i, 0, p).project(this.cam); for (let k = 1; k <= of; k++) { this.along(i, k / of, q).project(this.cam); if (p.z < 1 && q.z < 1) { const ax = ((p.x + 1) / 2) * w, ay = ((1 - p.y) / 2) * h, bx = ((q.x + 1) / 2) * w, by = ((1 - q.y) / 2) * h, t = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)), d = Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y); if (d < ld) { ld = d; link = i; } } p.copy(q); } });
    return [-1, link];
  }
  private at(e: PointerEvent) { const b = this.cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top] as const; }
  private hover(n: number, l: number, x: number, y: number) { if (n === this.hoverNode && l === this.hoverLink && n < 0 && l < 0) return; if (l !== this.hoverLink) this.wire = true; this.hoverNode = n; this.hoverLink = l; this.dirty = true; this.cv.style.cursor = n >= 0 || l >= 0 ? "pointer" : ""; this.on.hover(n, l, x, y); }
  private press = (e: PointerEvent) => {
    this.pts.add(e.pointerId); if (!this.g) return; const [x, y] = this.at(e), touch = e.pointerType === "touch"; this.down = { x, y, id: e.pointerId, moved: this.pts.size > 1, touch };
    if (e.button === 0 && this.force && this.pts.size === 1) { const [i] = this.hit(x, y, touch ? 22 : 9); if (i >= 0) { this.ctl.enabled = false; this.cv.setPointerCapture(e.pointerId); this.drag = { i, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(this.cam.getWorldDirection(new THREE.Vector3()), new THREE.Vector3(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2])) }; } }
  };
  private track = (e: PointerEvent) => {
    if (!this.g) return; const [x, y] = this.at(e);
    if (this.down && Math.hypot(x - this.down.x, y - this.down.y) > (this.down.touch ? 9 : 4)) this.down.moved = true;
    if (this.drag && this.down?.moved) { const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2((x / this.cv.clientWidth) * 2 - 1, 1 - (y / this.cv.clientHeight) * 2), this.cam); if (ray.ray.intersectPlane(this.drag.plane, V)) this.pos.set([V.x, V.y, V.z], this.drag.i * 3); if (this.force) this.force.heat = Math.max(this.force.heat, 0.25); this.geo = this.wire = this.dirty = true; return; }
    if (e.buttons || e.pointerType === "touch") { if (this.hoverNode >= 0 || this.hoverLink >= 0) this.hover(-1, -1, 0, 0); return; }
    const now = performance.now(); if (now - this.stopPick < (this.g.nodes.length > 8000 ? 60 : 16)) return; this.stopPick = now; this.hover(...this.hit(x, y, 8), x, y);
  };
  private release = (e: PointerEvent) => {
    this.pts.delete(e.pointerId); const d = this.down; this.down = null;
    if (this.drag) { const moved = d?.moved; this.drag = null; this.ctl.enabled = true; if (moved) { this.on.did("drag"); return; } }
    if (!d || d.moved || d.id !== e.pointerId || e.button !== 0 || e.type === "pointercancel" || !this.g) return;
    const [x, y] = this.at(e), [n, l] = this.hit(x, y, d.touch ? 22 : 8), now = performance.now(), was = this.tap;
    // The first press may open a panel, which moves the picture. The second still means what the first one hit.
    if (was && now - was.t < 420 && Math.hypot(e.clientX - was.x, e.clientY - was.y) < 14 && was.n < this.g.nodes.length) { this.tap = null; this.on.open(was.n); return; }
    this.tap = n >= 0 && !(e.ctrlKey || e.metaKey || e.shiftKey) ? { n, t: now, x: e.clientX, y: e.clientY } : null; this.on.pick(n, l, e.ctrlKey || e.metaKey || e.shiftKey);
  };

  // ---------- free exploration: springs along real links, everything else pushes apart ----------
  setFree(on: boolean) { if (!on) { if (this.force) this.wire = this.geo = this.dirty = true; this.force = null; return; } const n = this.g!.nodes.length; this.force = { v: new Float32Array(n * 3), heat: 1 }; this.move = null; this.size0.set(this.size); this.geo = this.wire = this.dirty = true; if (this.still) { for (let i = 0; i < 160; i++) this.simulate(); this.force.heat = 0; } }
  private simulate() {
    const g = this.g!, n = g.nodes.length, p = this.pos, f = this.force!, v = f.v, h = f.heat; f.heat *= 0.985;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const x = p[i * 3] - p[j * 3], y = p[i * 3 + 1] - p[j * 3 + 1], z = p[i * 3 + 2] - p[j * 3 + 2], d2 = x * x + y * y + z * z + 4; if (d2 > 90000) continue; const k = (260 * h) / d2 / Math.sqrt(d2); v[i * 3] += x * k; v[i * 3 + 1] += y * k; v[i * 3 + 2] += z * k; v[j * 3] -= x * k; v[j * 3 + 1] -= y * k; v[j * 3 + 2] -= z * k; }
    for (const l of g.links) { const a = l.a * 3, b = l.b * 3, x = p[b] - p[a], y = p[b + 1] - p[a + 1], z = p[b + 2] - p[a + 2], d = Math.sqrt(x * x + y * y + z * z) || 1, k = ((d - 17) / d) * 0.09 * h; v[a] += x * k; v[a + 1] += y * k; v[a + 2] += z * k; v[b] -= x * k; v[b + 1] -= y * k; v[b + 2] -= z * k; }
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { const q = i * 3 + c; if (this.drag?.i === i) { v[q] = 0; continue; } v[q] = (v[q] - p[q] * 0.0012 * h) * 0.82; p[q] += Math.max(-6, Math.min(6, v[q])); }
  }

  // ---------- camera ----------
  private seen: [number, number] | null = null; private set = -1e9;
  private fit() { const w = this.cv.parentElement!.clientWidth, h = this.cv.parentElement!.clientHeight; if (!w || !h) return; const had = this.seen; this.seen = [w, h]; this.r.setSize(w, h, false);
    // A panel that opens beside the graph takes width. Stepping back by as much keeps in view what was in view.
    if (had && had[1] === h && had[0] !== w && this.g && performance.now() - this.set > 600) { const k = had[0] / w, back = (p: THREE.Vector3, q: THREE.Vector3) => { const d = p.clone().sub(q); p.copy(q).add(d.setLength(Math.max(this.ctl.minDistance, Math.min(this.ctl.maxDistance, d.length() * k)))); }; back(this.cam.position, this.ctl.target); if (this.fly) { back(this.fly.p0, this.fly.q0); back(this.fly.p1, this.fly.q1); } }
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.texts = this.dirty = true; }
  camera() { return [...this.cam.position.toArray(), ...this.ctl.target.toArray()].map((v) => Math.round(v * 10) / 10).join(","); }
  setCamera(s: string) { const v = s.split(",").map(Number); if (v.length !== 6 || !v.every(Number.isFinite)) return false; this.set = performance.now(); this.fly = null; this.follow = -1; this.cam.position.set(v[0], v[1], v[2]); this.ctl.target.set(v[3], v[4], v[5]); this.ctl.update(); this.dirty = true; return true; }
  private go(p: THREE.Vector3, q: THREE.Vector3, ms = 850) { this.follow = -1; if (this.still) { this.cam.position.copy(p); this.ctl.target.copy(q); this.ctl.update(); this.dirty = true; this.on.moved(this.camera()); return; } this.fly = { t0: performance.now(), ms, p0: this.cam.position.clone(), p1: p, q0: this.ctl.target.clone(), q1: q }; }
  private place = (i: number) => { const v = this.g!.nodes[i]; return this.force ? new THREE.Vector3(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]) : new THREE.Vector3(v.x, v.y, v.z); };
  /** Moves so that the given nodes, or all of them, fill the view. Keeps the direction one is looking in unless told otherwise. */
  frame(which: number[] | null, dir?: THREE.Vector3, ms?: number) {
    const ids = which?.length ? which : this.g!.nodes.map((_, i) => i); if (!ids.length) return; const d = (dir ?? this.cam.position.clone().sub(this.ctl.target)).clone().normalize(), box = new THREE.Box3(); ids.forEach((i) => box.expandByPoint(this.place(i)));
    const mid = box.getCenter(new THREE.Vector3()), up = Math.abs(d.y) > 0.98 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0), right = up.clone().cross(d).normalize(), top = d.clone().cross(right), ty = Math.tan((this.cam.fov * Math.PI) / 360) * 0.86, tx = ty * this.cam.aspect; let far = 60;
    for (const i of ids) { const p = this.place(i).sub(mid), r = this.size[i] + 5, z = p.dot(d); far = Math.max(far, z + (Math.abs(p.dot(right)) + r) / tx, z + (Math.abs(p.dot(top)) + r) / ty); }
    // Nearer things look larger, so the middle of the graph is not the middle of the picture. Look again and correct.
    const c = this.cam.clone(); let dist = far; const aim = mid.clone(); if (ids.length > 1) for (let n = 0; n < 5; n++) { c.position.copy(aim).addScaledVector(d, dist); c.up.copy(up.y ? up : new THREE.Vector3(0, 1, 0)); c.lookAt(aim); c.updateMatrixWorld(); c.updateProjectionMatrix(); let [l, r, b, t] = [Infinity, -Infinity, Infinity, -Infinity]; for (const i of ids) { const p = this.place(i), e = ((this.size[i] + 3) / Math.max(1, p.distanceTo(c.position))) / Math.tan((this.cam.fov * Math.PI) / 360); p.project(c); l = Math.min(l, p.x - e / c.aspect); r = Math.max(r, p.x + e / c.aspect); b = Math.min(b, p.y - e); t = Math.max(t, p.y + e); }
      const s = Math.tan((this.cam.fov * Math.PI) / 360) * dist; aim.addScaledVector(right, ((l + r) / 2) * s * c.aspect).addScaledVector(top, ((b + t) / 2 + 0.02) * s); dist = Math.max(60, dist * Math.max((r - l) / 2 / 0.86, (t - b) / 2 / 0.76)); }
    this.go(aim.clone().add(d.multiplyScalar(Math.min(8800, dist))), aim, ms);
  }
  preset(p: Preset, ms?: number, round = false) {
    const N = this.g!.nodes; if (!N.length) return;
    if (p === "home") return this.frame(null, new THREE.Vector3(0.08, 0.8, 1), ms);
    if (p === "side") return this.frame(null, new THREE.Vector3(0, 0.001, 1), ms); if (p === "top") return this.frame(null, new THREE.Vector3(0, 1, 0.002), ms); if (p === "end") return this.frame(null, new THREE.Vector3(1, 0.12, 0.05), ms);
    // Stand beside the present and look back along the history.
    const xs = N.map((v) => v.x), hi = Math.max(...xs), lo = Math.min(...xs), len = hi - lo; if (round) { const v = N.reduce((a, b) => (b.born > a.born ? b : a)), q = new THREE.Vector3(v.x, v.y, v.z), a = q.clone().setY(0).normalize(); return this.go(q.clone().addScaledVector(a, 150).add(new THREE.Vector3(0, 62, 0)), q.clone().multiplyScalar(0.55), ms); }
    if (len < 340 || this.force) return this.frame(null, new THREE.Vector3(0.42, 0.34, 1), ms);
    const q = new THREE.Vector3(hi - Math.min(len * 0.2, 105), 0, 0), span = Math.max(...N.map((v) => Math.abs(v.y))), back = 150 + span * 0.7; this.go(new THREE.Vector3(hi + back * 0.52, back * 0.52 + 14, back * 1.02), q, ms);
  }
  focus(i: number) { const q = this.place(i), d = this.cam.position.clone().sub(this.ctl.target).normalize(); this.go(q.clone().add(d.multiplyScalar(Math.max(70, this.size[i] * 9))), q, 700); }
  zoom(f: number) { const d = this.cam.position.clone().sub(this.ctl.target); d.setLength(Math.max(this.ctl.minDistance, Math.min(this.ctl.maxDistance, d.length() * f))); this.go(this.ctl.target.clone().add(d), this.ctl.target.clone(), 260); }
  turn(a: number, b: number) { const d = this.cam.position.clone().sub(this.ctl.target), s = new THREE.Spherical().setFromVector3(d); s.theta += a; s.phi = Math.max(0.05, Math.min(3.09, s.phi + b)); this.go(this.ctl.target.clone().add(d.setFromSpherical(s)), this.ctl.target.clone(), 260); }
  pan(x: number, y: number) { const k = this.ctl.getDistance() * 0.14, r = new THREE.Vector3().setFromMatrixColumn(this.cam.matrix, 0).multiplyScalar(x * k).add(new THREE.Vector3().setFromMatrixColumn(this.cam.matrix, 1).multiplyScalar(y * k)); this.go(this.cam.position.clone().add(r), this.ctl.target.clone().add(r), 220); }
  /** Chooses the middle of attention: the picture glides until this node stands in its centre, coming closer only from far away. */
  centre(i: number) { const q = this.place(i), d = this.cam.position.clone().sub(this.ctl.target), far = d.length(); if (far > 420) d.setLength(Math.max(330, far * 0.62)); this.go(q.clone().add(d), q, 750); }
  /** Keeps all that exists so far in view, so that the picture opens up as the history grows. */
  private widen(dt: number) {
    const g = this.g!; let r = 34, y = 0; for (let i = 0; i < g.nodes.length; i++) if (this.grown(i) > 0) { r = Math.max(r, Math.hypot(g.nodes[i].x, g.nodes[i].z) + 12); y = Math.max(y, g.nodes[i].y); }
    const want = Math.min(8800, (r * 1.16) / Math.tan((this.cam.fov * Math.PI) / 360) / Math.min(1.35, this.cam.aspect) + 30), d = this.cam.position.clone().sub(this.ctl.target), far = d.length(), e = 1 - Math.exp(-dt * 1.9); V.set(0, y * 0.35, 0).sub(this.ctl.target).multiplyScalar(e); d.setLength(far + (want - far) * e); this.ctl.target.add(V); this.cam.position.copy(this.ctl.target).add(d); if (V.lengthSq() > 0.001 || Math.abs(want - far) > 0.3) this.dirty = true;
  }
  /** Follows a node. With `wide`, the whole of the history that exists so far instead. */
  chase(i: number, wide = false) { this.wide = wide && !this.still; this.follow = this.still ? -1 : i; if (this.still && i >= 0) { V.copy(this.place(i)).sub(this.ctl.target); this.ctl.target.add(V); this.cam.position.add(V); this.dirty = true; } }
  get distance() { return this.ctl.getDistance(); }
  get view() { return { target: this.ctl.target, position: this.cam.position }; }

  // ---------- pictures ----------
  png() { this.dirty = false; this.r.render(this.scene, this.cam); const c = document.createElement("canvas"); c.width = this.cv.width; c.height = this.cv.height; const x = c.getContext("2d")!; x.fillStyle = this.paint.bg; x.fillRect(0, 0, c.width, c.height); x.drawImage(this.cv, 0, 0); const k = c.width / this.cv.clientWidth; x.scale(k, k); x.font = "500 12px 'Geologica Variable', sans-serif"; x.textBaseline = "middle"; for (const d of this.pool) if (d.style.display !== "none") { const m = /translate\(([-\d.]+)px, ([-\d.]+)px/.exec(d.style.transform); if (m) { x.fillStyle = getComputedStyle(d).color; x.fillText(d.textContent ?? "", +m[1], +m[2] + 9); } } return c.toDataURL("image/png"); }
  /** The present view as a drawing, back to front. */
  svg() {
    const w = this.cv.clientWidth, h = this.cv.clientHeight, f = h / (2 * Math.tan((this.cam.fov * Math.PI) / 360)), esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;"), v = new THREE.Vector3(), X = (q: THREE.Vector3) => `${(((q.x + 1) / 2) * w).toFixed(1)} ${(((1 - q.y) / 2) * h).toFixed(1)}`, parts: string[] = [];
    this.g!.links.forEach((_, i) => { if (this.hides(i)) return; const pts: string[] = []; for (let k = 0; k <= 10; k++) { this.along(i, k / 10, v).project(this.cam); if (v.z > 1) return; pts.push(X(v)); } parts.push(`<polyline fill="none" stroke="#${this.linkTone(i, 1).getHexString()}" stroke-width="1.4" points="${pts.join(" ")}"/>`); });
    this.g!.nodes.map((_, i) => ({ i, d: this.place(i).distanceTo(this.cam.position) })).sort((a, b) => b.d - a.d).forEach(({ i, d }) => { this.project(i, v); if (v.z > 1) return; const [x, y] = X(v).split(" "); parts.push(`<circle cx="${x}" cy="${y}" r="${((this.size[i] / d) * f).toFixed(1)}" fill="#${this.tone(this.look!.color[i], i).getHexString()}"${this.look!.ring[i] ? ` stroke="${this.paint.violet}" stroke-width="1.5"` : ""}/>`); });
    for (const d of this.pool) if (d.style.display !== "none") { const m = /translate\(([-\d.]+)px, ([-\d.]+)px/.exec(d.style.transform); if (m) parts.push(`<text x="${m[1]}" y="${+m[2] + 13}" font-size="12" font-family="sans-serif" fill="${getComputedStyle(d).color}">${esc(d.textContent ?? "")}</text>`); }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${this.paint.bg}"/>${parts.join("")}</svg>`;
  }
}
export const canDraw = () => { try { const c = document.createElement("canvas"), g = c.getContext("webgl2"); if (!g) return false; g.getExtension("WEBGL_lose_context")?.loseContext(); return true; } catch { return false; } };
