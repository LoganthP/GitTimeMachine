/**
 * Every commit of a history as one point, and five ways to stand them up: a tunnel one can fly through, a clock, a skyline, a road that
 * winds outwards, and a word. All places are worked out on the graphics card, so changing from one to the next costs nothing.
 */
import * as THREE from "three";

export type Shape = 0 | 1 | 2 | 3 | 4;
export interface History { n: number; t0: number; tags: [hour: number, name: string][]; b: string }
export interface View { from: Shape; to: Shape; mix: number; /** How far one has travelled down the tunnel, 0 now, 1 at the first commit. */ travel: number; /** Turns the skyline and the road. */ turn: number }
export interface Label { x: number; y: number; z: number; text: string }

const LONG = 4200, YEAR = 365.2425 * 86400;
const VERT = /* glsl */ `
attribute float aT; attribute vec3 aX; attribute vec3 aBin; attribute vec3 aWord;
uniform int uFrom; uniform int uTo; uniform float uMix; uniform float uTime; uniform float uPx; uniform float uYears; uniform vec3 uHand; uniform float uDim; uniform float uTravel;
uniform vec3 uNow; uniform vec3 uThen; uniform vec3 uOld; uniform vec3 uMerge;
varying vec3 vC; varying float vA; varying float vN;
const float PI = 3.14159265;
vec3 place(int k) {
  float h = aX.x, s = aX.z, a = PI * 0.5 - (h - 0.5) * 2.0 * PI;
  if (k == 0) { float r = 27.0 + 34.0 * s * s; a += sin(uTime * 0.16 + s * 40.0) * 0.012; return vec3(cos(a) * r, sin(a) * r, -(1.0 - aT) * ${LONG.toFixed(1)}); }
  if (k == 1) { float r = 34.0 + 186.0 * pow(aT, 0.86); return vec3(cos(a) * r, sin(a) * r, (s - 0.5) * 7.0); }
  if (k == 2) return aBin;
  if (k == 3) { float w = aT * uYears * 2.0 * PI + 1.2, r = 26.0 + 196.0 * aT, u = h * 2.0 * PI, e = 1.4 + 2.6 * s; return vec3(cos(w) * (r + cos(u) * e), 92.0 * pow(1.0 - aT, 1.5) - 30.0 + sin(u) * e, sin(w) * (r + cos(u) * e)); }
  vec3 p = aWord; vec2 d = p.xy - uHand.xy; float l = length(d); p.xy += d / max(l, 0.5) * uHand.z * 15.0 * exp(-l * l / 420.0); p.z += uHand.z * 60.0 * exp(-l * l / 420.0) * (s - 0.3); return p + vec3(0.0, sin(uTime * 0.8 + p.x * 0.03) * 1.1, 0.0);
}
void main() {
  float own = clamp(uMix * 1.5 - 0.5 * fract(aX.z * 7.13 + aT * 0.6), 0.0, 1.0); own = own * own * (3.0 - 2.0 * own);
  vec3 p = mix(place(uFrom), place(uTo), own);
  float mid = sin(own * PI); p += vec3(sin(aX.z * 91.0), cos(aX.z * 57.0), sin(aX.z * 33.0)) * mid * 34.0;
  vec4 mv = modelViewMatrix * vec4(p, 1.0); float d = max(0.001, -mv.z); gl_Position = projectionMatrix * mv;
  float tun = (uFrom == 0 ? 1.0 - own : 0.0) + (uTo == 0 ? own : 0.0); if (uFrom == 0 && uTo == 0) tun = 1.0;
  float word = (uFrom == 4 ? 1.0 - own : 0.0) + (uTo == 4 ? own : 0.0);
  float size = mix(uFrom == 2 || uTo == 2 ? 1.15 : 1.05, 1.08, tun) * mix(0.75 + 0.5 * aX.z, 0.6 + 0.9 * aX.z, tun) * (1.0 + 0.35 * aX.y) * (1.0 - 0.42 * word), px = size * uPx / d;
  float age = 1.0 - aT; vec3 c = mix(uNow, uThen, smoothstep(0.0, 0.5, age)); c = mix(c, uOld, smoothstep(0.5, 1.0, age)); c = mix(c, uMerge, aX.y * 0.75);
  float wave = exp(-pow((fract(aT * 3.0 + uTime * 0.045) - 0.5) * 16.0, 2.0)) * tun;
  vC = c * (1.0 + wave * 0.9 + 0.25 * word);
  float fade = mix(1.0, exp(-d / 700.0) * smoothstep(1.0, 26.0, d), tun);
  vA = fade * min(1.0, px * px * mix(0.5, 0.42, tun)) * uDim * mix(0.95, 1.0, max(tun, word)); vA /= 1.0 + max(0.0, px - 5.0) * 0.3;
  vN = 1.0 - 0.3 * tun;
  gl_PointSize = clamp(px * 1.9, 1.3, 46.0);
}`;
const FRAG = /* glsl */ `
varying vec3 vC; varying float vA; varying float vN;
void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.45, d); if (a * vA < 0.004) discard; gl_FragColor = vec4(vC * a * vA, a * vA * vN); }`;

/** Reads the packed history: when each commit was written, at what time of day, and whether it was a merge. */
function read(h: History) {
  const raw = atob(h.b), n = h.n, hour = new Float64Array(n), day = new Float32Array(n), merge = new Uint8Array(n); let t = 0;
  for (let i = 0; i < n; i++) { t += raw.charCodeAt(i * 2); const v = raw.charCodeAt(i * 2 + 1); hour[i] = t; day[i] = (v & 127) / 72; merge[i] = v >> 7; }
  return { hour, day, merge, last: t };
}

export function field(cv: HTMLCanvasElement, h: History, lost: () => void) {
  const r = new THREE.WebGLRenderer({ canvas: cv, antialias: false, alpha: false, powerPreference: "high-performance", preserveDrawingBuffer: false });
  r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace; r.setClearColor(new THREE.Color().setRGB(7 / 255, 9 / 255, 13 / 255), 1);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(58, 1, 0.5, 5200), { hour, day, merge, last } = read(h), n = h.n;

  // Buffers are filled in a shuffled order, so that a slow machine can draw a fair part of the points instead of all.
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const order = new Uint32Array(n); for (let i = 0; i < n; i++) order[i] = i; for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)), x = order[i]; order[i] = order[j]; order[j] = x; }
  const start = new Date(h.t0 * 1000), y0 = start.getUTCFullYear(), heap = new Map<number, number>(), bins = new Float32Array(n * 3); let tall = 0, tallAt = 0;
  const jan: number[] = []; for (let y = y0; y < y0 + 60; y++) jan.push(Date.UTC(y, 0, 1) / 1000);
  let yr = 0; for (let i = 0; i < n; i++) { const t = h.t0 + hour[i] * 3600; while (t >= jan[yr + 1]) yr++; const w = Math.min(52, Math.floor((t - jan[yr]) / 604800)), k = yr * 60 + w, c = heap.get(k) ?? 0; heap.set(k, c + 1); if (c + 1 > tall) { tall = c + 1; tallAt = k; } bins.set([w, c, yr], i * 3); }
  const rows = yr + 1, T = new Float32Array(n), X = new Float32Array(n * 3), B = new Float32Array(n * 3), zero = new Float32Array(n * 3), word = new Float32Array(n * 3);
  const row = (y: number) => (y - (rows - 1) / 2) * 12.5, col = (w: number) => (w - 26) * 7.2;
  for (let k = 0; k < n; k++) { const i = order[k]; T[k] = hour[i] / last; X.set([day[i] + (rnd() - 0.5) / 72, merge[i], rnd()], k * 3); const lay = Math.floor(bins[i * 3 + 1] / 3), at = bins[i * 3 + 1] % 3; B.set([col(bins[i * 3]) + (at - 1) * 1.7, lay * 1.25 - 22, row(bins[i * 3 + 2]) + (rnd() - 0.5) * 2.4], k * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(zero, 3)); g.setAttribute("aT", new THREE.BufferAttribute(T, 1)); g.setAttribute("aX", new THREE.BufferAttribute(X, 3)); g.setAttribute("aBin", new THREE.BufferAttribute(B, 3)); g.setAttribute("aWord", new THREE.BufferAttribute(word, 3));
  const col3 = (x: string) => { const c = parseInt(x.slice(1), 16); return new THREE.Vector3((c >> 16) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255); };
  const u = { uFrom: { value: 0 }, uTo: { value: 0 }, uMix: { value: 0 }, uTime: { value: 0 }, uPx: { value: 800 }, uYears: { value: (last * 3600) / YEAR }, uHand: { value: new THREE.Vector3(1e5, 1e5, 0) }, uDim: { value: 1 }, uTravel: { value: 0 }, uNow: { value: col3("#4fd6ea") }, uThen: { value: col3("#7f89ff") }, uOld: { value: col3("#6d7a92") }, uMerge: { value: col3("#c9a6ff") } };
  const dots = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: u, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, depthTest: false, depthWrite: false, transparent: true })); dots.frustumCulled = false; scene.add(dots);

  // ---------- light that is drawn out by speed ----------
  const ST = Math.min(7000, n), sp = new Float32Array(ST * 6), se = new Float32Array(ST * 2), sh = new Float32Array(ST * 2);
  for (let k = 0; k < ST; k++) { const h0 = X[k * 3], q = X[k * 3 + 2], a = Math.PI * 0.5 - (h0 - 0.5) * 2 * Math.PI, rr = 27 + 34 * q * q, z = -(1 - T[k]) * LONG; sp.set([Math.cos(a) * rr, Math.sin(a) * rr, z, Math.cos(a) * rr, Math.sin(a) * rr, z], k * 6); se.set([0, 1], k * 2); sh.set([1 - T[k], 1 - T[k]], k * 2); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.BufferAttribute(sp, 3)); sg.setAttribute("aEnd", new THREE.BufferAttribute(se, 1)); sg.setAttribute("aAge", new THREE.BufferAttribute(sh, 1));
  const warp = { uWarp: { value: 0 }, uNow: u.uNow, uThen: u.uThen, uOld: u.uOld };
  const streaks = new THREE.LineSegments(sg, new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: warp,
    vertexShader: `attribute float aEnd; attribute float aAge; uniform float uWarp; uniform vec3 uNow; uniform vec3 uThen; uniform vec3 uOld; varying vec3 vC; void main() { vec3 p = position; p.z -= aEnd * uWarp; vec4 mv = modelViewMatrix * vec4(p, 1.0); float d = -mv.z; vec3 c = mix(uNow, uThen, smoothstep(0.0, 0.5, aAge)); c = mix(c, uOld, smoothstep(0.5, 1.0, aAge)); vC = c * (1.0 - aEnd) * exp(-max(d, 0.0) / 330.0) * min(1.0, abs(uWarp) / 24.0) * 0.8; gl_Position = projectionMatrix * mv; }`, fragmentShader: `varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.0); }` })); streaks.frustumCulled = false; streaks.visible = false; scene.add(streaks);

  // ---------- one gate for every release ----------
  const m = h.tags.length, ringMat = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uOn: { value: 1 } },
    vertexShader: `varying float vA; uniform float uOn; void main() { vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0); float d = -mv.z; vA = exp(-d / 420.0) * smoothstep(4.0, 60.0, d) * uOn; gl_Position = projectionMatrix * mv; }`, fragmentShader: `varying float vA; void main() { gl_FragColor = vec4(vec3(0.91, 0.72, 0.4) * vA * 0.75, 1.0); }` });
  const gates = new THREE.InstancedMesh(new THREE.TorusGeometry(64, 0.16, 5, 128), ringMat, m), M = new THREE.Matrix4(), zOf = (hr: number) => -(1 - hr / last) * LONG; h.tags.forEach(([hr], i) => gates.setMatrixAt(i, M.makeTranslation(0, 0, zOf(hr)))); gates.frustumCulled = false; scene.add(gates);
  const sheet = document.createElement("canvas"), cw = 256, ch = 96, across = 8; sheet.width = cw * across; sheet.height = ch * Math.ceil(m / across); const map = new THREE.CanvasTexture(sheet); map.colorSpace = THREE.NoColorSpace; map.generateMipmaps = true;
  const write = () => { const c = sheet.getContext("2d")!; c.clearRect(0, 0, sheet.width, sheet.height); c.fillStyle = "#fff"; c.font = '500 62px "Geologica Variable", sans-serif'; c.textBaseline = "middle"; h.tags.forEach(([, name], i) => c.fillText(name.replace(/^v/, ""), (i % across) * cw + 8, Math.floor(i / across) * ch + ch / 2)); map.needsUpdate = true; }; write();
  const P: number[] = [], UV: number[] = [], ix: number[] = []; h.tags.forEach(([hr], i) => { const a = 0.62, x = Math.cos(a) * 66, y = Math.sin(a) * 66, z = zOf(hr), w = 26, t = w * (ch / cw), x0 = (i % across) / across, y1 = 1 - (Math.floor(i / across) * ch) / sheet.height, x1 = x0 + 1 / across, y2 = y1 - ch / sheet.height, k = i * 4; P.push(x, y, z, x + w, y, z, x + w, y + t, z, x, y + t, z); UV.push(x0, y2, x1, y2, x1, y1, x0, y1); ix.push(k, k + 1, k + 2, k, k + 2, k + 3); });
  const tg = new THREE.BufferGeometry(); tg.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); tg.setAttribute("uv", new THREE.Float32BufferAttribute(UV, 2)); tg.setIndex(ix);
  const names = new THREE.Mesh(tg, new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uMap: { value: map }, uOn: ringMat.uniforms.uOn }, vertexShader: `varying vec2 vU; varying float vA; uniform float uOn; void main() { vU = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); float d = -mv.z; vA = exp(-d / 260.0) * smoothstep(30.0, 90.0, d) * uOn; gl_Position = projectionMatrix * mv; }`, fragmentShader: `varying vec2 vU; varying float vA; uniform sampler2D uMap; void main() { gl_FragColor = vec4(vec3(0.95, 0.78, 0.5) * texture2D(uMap, vU).a * vA, 1.0); }` })); names.frustumCulled = false; scene.add(names);

  // ---------- where one stands ----------
  let W = 1, H = 1, ratio = Math.min(2, devicePixelRatio || 1); const v: View = { from: 0, to: 0, mix: 0, travel: 0, turn: 0 }, hand = { x: 0, y: 0, ex: 0, ey: 0, on: 0, px: 0, py: 0 };
  const pos = [new THREE.Vector3(), new THREE.Vector3()], aim = [new THREE.Vector3(), new THREE.Vector3()], shift = [0, 0], lift = [0, 0]; let dive = 1;
  const stand = (k: Shape, i: 0 | 1) => {
    const a = W / H, wide = a > 1.15, tan = Math.tan((58 * Math.PI) / 360), far = (hw: number, hh: number) => Math.max(hh / tan, hw / (tan * a * (wide ? 0.62 : 0.96))); shift[i] = k && k < 4 && wide ? 0.155 : 0; lift[i] = k && k < 4 && !wide ? 0.17 : 0;
    if (k === 0) { const z = 70 + dive * 900 - v.travel * (LONG + 70 - 26), calm = 1 - Math.max(0, v.travel - 0.94) / 0.06; pos[i].set(hand.ex * 9 * calm, -hand.ey * 7 * calm, z); aim[i].set(-hand.ex * 26 * calm, hand.ey * 20 * calm, z - 260); }
    else if (k === 1) { const d = far(262, 262); pos[i].set(hand.ex * 40, -hand.ey * 30, d); aim[i].set(0, 0, 0); }
    else if (k === 2) { const d = far(216, 124) * 1.12, t = -0.42 + v.turn * 0.55 + hand.ex * 0.12; pos[i].set(Math.sin(t) * d * 0.9, d * (0.42 - hand.ey * 0.06), Math.cos(t) * d * 0.9); aim[i].set(0, 2, 0); }
    else if (k === 3) { const d = far(250, 160) * 1.04, t = 0.3 + v.turn * 0.9 + hand.ex * 0.12; pos[i].set(Math.sin(t) * d * 0.82, d * (0.6 - hand.ey * 0.06), Math.cos(t) * d * 0.82); aim[i].set(0, 0, 0); }
    else { const d = Math.max(120, 212 / (tan * a)); pos[i].set(hand.ex * 24, -hand.ey * 14, d); aim[i].set(0, 0, 0); }
  };
  const ease = (t: number) => t * t * (3 - 2 * t); let clock = 0, was = 0, speed = 0, budget = 0, frames = 0, slow = 0, drawn = 0;
  const look = () => { stand(v.from, 0); stand(v.to, 1); const t = ease(v.mix); cam.position.lerpVectors(pos[0], pos[1], t); aim[0].lerp(aim[1], t); cam.lookAt(aim[0]); const s = shift[0] + (shift[1] - shift[0]) * t, l = lift[0] + (lift[1] - lift[0]) * t; if (Math.abs(s) + Math.abs(l) > 0.001) cam.setViewOffset(W, H, -s * W, l * H, W, H); else cam.clearViewOffset(); cam.updateMatrixWorld(); };
  const V = new THREE.Vector3();
  cv.addEventListener("webglcontextlost", (e) => { e.preventDefault(); lost(); });
  return {
    view: v, /** Keeps every pixel and point, however slow. For taking pictures. */ steady: false, years: rows, tall: { count: tall, year: y0 + Math.floor(tallAt / 60) },
    size() { W = cv.clientWidth || innerWidth; H = cv.clientHeight || innerHeight; r.setPixelRatio(ratio); r.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix(); u.uPx.value = (H * ratio) / (2 * Math.tan((58 * Math.PI) / 360)); },
    point(x: number, y: number, on: boolean) { hand.x = x - 0.5; hand.y = y - 0.5; hand.px = x; hand.py = y; hand.on = on ? 1 : 0; },
    /** Draws one picture. `dt` is the time since the last one in seconds, 0 for a page that keeps still. */
    draw(dt: number) {
      clock += dt; const k = dt ? Math.min(1, dt * 4) : 1; hand.ex += (hand.x - hand.ex) * k; hand.ey += (hand.y - hand.ey) * k; dive = dt ? dive * Math.exp(-dt * 2.6) : 0; if (dive < 0.0005) dive = 0;
      u.uFrom.value = v.from; u.uTo.value = v.to; u.uMix.value = v.mix; u.uTime.value = clock; u.uTravel.value = v.travel; const tun = (v.from === 0 ? 1 - v.mix : 0) + (v.to === 0 && v.from !== 0 ? v.mix : 0); ringMat.uniforms.uOn.value = Math.max(0, tun * 2 - 1) * (1 - Math.max(0, v.travel - 0.97) / 0.03); gates.visible = names.visible = tun > 0.5; const v0 = dt ? ((v.travel - was) * LONG) / dt : 0; was = v.travel; speed += (v0 - speed) * Math.min(1, dt * 8); warp.uWarp.value = Math.max(-90, Math.min(90, speed * 0.16)); streaks.visible = tun > 0.5 && Math.abs(warp.uWarp.value) > 0.6;
      look(); if (v.to === 4) { V.set(hand.px * 2 - 1, 1 - hand.py * 2, 0.5).unproject(cam).sub(cam.position); const s = -cam.position.z / V.z; const hx = cam.position.x + V.x * s, hy = cam.position.y + V.y * s, hh = u.uHand.value; hh.x += (hx - hh.x) * (hh.x > 1e4 ? 1 : 0.2); hh.y += (hy - hh.y) * (hh.y > 1e4 ? 1 : 0.2); hh.z += (hand.on - hh.z) * 0.08; }
      r.render(scene, cam);
      // Too slow for this machine: first fewer pixels, then fewer points.
      const t = performance.now(), gap = (t - drawn) / 1000; drawn = t; // A long gap is a window in the background, not a slow machine.
      if (dt > 0 && gap < 0.25 && !this.steady) { budget += gap; if (++frames === 30) { slow = budget / 30 > 0.03 ? slow + 1 : 0; budget = frames = 0; if (slow === 2) { slow = 0; if (ratio > 1) { ratio = Math.max(1, ratio * 0.7); this.size(); } else if (g.drawRange.count === Infinity || g.drawRange.count > n * 0.3) g.setDrawRange(0, Math.ceil(Math.min(n, g.drawRange.count) * 0.6)); } } }
    },
    /** Where a place in the picture is on the screen, or null if it is behind. */
    where(x: number, y: number, z: number): [number, number] | null { V.set(x, y, z).project(cam); return V.z > 1 ? null : [((V.x + 1) / 2) * W, ((1 - V.y) / 2) * H]; },
    labels(k: Shape): Label[] {
      if (k === 1) return [["Noon", 0], ["6 pm", 0.25], ["Midnight", 0.5], ["6 am", 0.75]].map(([text, q]) => ({ text: text as string, x: Math.sin((q as number) * 2 * Math.PI) * 240, y: Math.cos((q as number) * 2 * Math.PI) * 236, z: 0 }));
      if (k === 2) return [...["Jan", "Apr", "Jul", "Oct"].map((text, i) => ({ text, x: col(i * 13 + 2), y: -26, z: row(rows - 1) + 22 })), ...[0, 5, 10, 15, rows - 1].map((y) => ({ text: String(y0 + y), x: col(54) + 10, y: -24, z: row(y) }))];
      if (k === 3) return [2005, 2010, 2015, 2020, 2026].map((y, i) => { const t = i ? (Date.UTC(y, 0, 1) / 1000 - h.t0) / (last * 3600) : 0, w = t * u.uYears.value * 2 * Math.PI + 1.2, q = 26 + 196 * t; return { text: String(y), x: Math.cos(w) * q, y: 92 * Math.pow(1 - t, 1.5) - 18, z: Math.sin(w) * q }; });
      return [];
    },
    /** Lets the points write a word. The font has to be there already. */
    spell(text: string, font: string) {
      const c = document.createElement("canvas"), k = 4, w = 400 * k, hh = 90 * k; c.width = w; c.height = hh; const x = c.getContext("2d", { willReadFrequently: true })!; x.font = font.replace("$", String(60 * k)); const f = (w * 0.97) / x.measureText(text).width; x.font = font.replace("$", String(60 * k * Math.min(1, f))); x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = "#fff"; x.fillText(text, w / 2, hh / 2);
      const d = x.getImageData(0, 0, w, hh).data, on: number[] = []; for (let i = 3; i < d.length; i += 4) if (d[i] > 120) on.push(i >> 2);
      // Points take the letters from left to right in the order of time, so the word begins with the oldest commits.
      const cols: number[][] = Array.from({ length: w }, () => []); for (const p of on) cols[p % w].push(p); const flat = cols.flat();
      for (let q = 0; q < n; q++) { const p = flat[Math.min(flat.length - 1, Math.floor((Math.min(0.9999, Math.max(0, T[q] + (rnd() - 0.5) * 0.01))) * flat.length))]; word.set([((p % w) + rnd() - w / 2) / k, -(Math.floor(p / w) + rnd() - hh / 2) / k, (rnd() - 0.5) * 5], q * 3); } g.attributes.aWord.needsUpdate = true;
    },
    letters: write,
    free() { r.dispose(); },
  };
}
