/**
 * Draws parent links as solid cords. Every cord is a curve that leaves one commit in the direction history runs and arrives at the next one the same way,
 * so neighbouring links meet without a corner. The curve, its growth and the light running along it are computed on the graphics card.
 */
import * as THREE from "three";
const STRIDE = 24, head = /* glsl */ `
  vec3 curve(float t) { float u = 1.0 - t; return (1.0 + 2.0 * t) * u * u * aP0 + t * u * u * aT0 + t * t * (3.0 - 2.0 * t) * aP1 - t * t * u * aT1; }
  vec3 slope(float t) { return (6.0 * t * t - 6.0 * t) * (aP0 - aP1) + (1.0 - 4.0 * t + 3.0 * t * t) * aT0 + (3.0 * t * t - 2.0 * t) * aT1; }`;
const vert = /* glsl */ `
  attribute vec3 aP0, aT0, aP1, aT1, aC0, aC1; attribute vec4 aS; attribute vec2 aW;
  uniform float uPixel, uClock, uRamp, uThick; varying float vS, vSide, vLen, vHot, vGrow, vDepth, vWide; varying vec3 vC;
  ${head}
  void main() {
    float t = position.x; vS = mix(aS.x, aS.y, t); vLen = aS.z; vHot = aW.y; vGrow = clamp((uClock - aS.w) / uRamp + 1.0, 0.0, 1.0); vGrow = 1.0 - pow(1.0 - vGrow, 2.0);
    vec4 v = modelViewMatrix * vec4(curve(t), 1.0); vec3 d = mat3(modelViewMatrix) * slope(t); vec3 side = normalize(cross(d + vec3(1e-5), v.xyz)); vDepth = -v.z;
    float thin = uPixel * max(0.1, -v.z) * (0.55 + 0.75 * aW.x), wide = aW.x * uThick * (1.0 + 0.45 * max(0.0, vHot)); vWide = min(1.0, wide / thin); float w = max(wide, thin * 0.75);
    v.xyz += side * position.y * w; vSide = position.y; vC = mix(aC0, aC1, vS); gl_Position = projectionMatrix * v;
  }`;
const frag = /* glsl */ `
  uniform float uTime, uFlow, uNear, uFar; uniform bool uDark; varying float vS, vSide, vLen, vHot, vGrow, vDepth, vWide; varying vec3 vC;
  void main() {
    if (vS > vGrow || vGrow <= 0.0) discard;
    float r = sqrt(max(0.0, 1.0 - vSide * vSide)), at = vS * vLen; vec3 c = vC * mix(1.0, uDark ? 0.5 + 0.62 * r : 0.72 + 0.34 * r, vWide);
    // A light travels from parent to child, the way time runs. Chosen links carry more of it.
    float gap = vHot > 0.5 ? 46.0 : 150.0, p = fract(at / gap - uTime * (vHot > 0.5 ? 0.75 : 0.16)), run = smoothstep(0.72, 0.97, p) * (1.0 - smoothstep(0.97, 1.0, p));
    float lift = run * uFlow * (vHot > 0.5 ? 0.9 : vHot < -0.5 ? 0.0 : 0.45); c = uDark ? c + (vC * 0.7 + 0.22) * lift : mix(c, c * 0.45, lift);
    float tip = vGrow < 1.0 ? exp(-(vGrow - vS) * vLen * 0.22) : 0.0; c = uDark ? c + (vC + 0.35) * tip : mix(c, c * 0.4, tip);
    float a = (vHot < -0.5 ? (uDark ? 0.13 : 0.2) : vHot > 0.5 ? 1.0 : 0.94) * smoothstep(1.0, 1.0 - max(0.12, fwidth(vSide)), abs(vSide)) * mix(0.8, 1.0, vWide) * (1.0 - 0.9 * smoothstep(uNear, uFar, vDepth));
    if (a < 0.01) discard; gl_FragColor = vec4(c, a);
    #include <colorspace_fragment>
  }`;

export class Cords {
  mesh: THREE.Mesh; private mat: THREE.ShaderMaterial; private data = new Float32Array(); private buf: THREE.InstancedInterleavedBuffer | null = null; private at = 0; private steps = 0;
  constructor() { this.mat = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uPixel: { value: 0.002 }, uClock: { value: 1e9 }, uRamp: { value: 1 }, uThick: { value: 1 }, uTime: { value: 0 }, uFlow: { value: 1 }, uNear: { value: 400 }, uFar: { value: 4000 }, uDark: { value: true } } }); this.mesh = new THREE.Mesh(new THREE.InstancedBufferGeometry(), this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; }
  get u() { return this.mat.uniforms as Record<string, { value: number | boolean }>; }
  /** Makes room for this many curve pieces. Large graphs use fewer corners for each. */
  room(n: number) {
    const steps = n > 16000 ? 3 : n > 5000 ? 6 : n > 1500 ? 9 : 14; if (this.data.length >= n * STRIDE && this.data.length <= Math.max(64, n * 3) * STRIDE && steps === this.steps) return;
    this.steps = steps; this.data = new Float32Array(Math.max(1, n) * STRIDE); this.mesh.geometry.dispose(); const g = new THREE.InstancedBufferGeometry(), v: number[] = [], idx: number[] = []; for (let i = 0; i <= steps; i++) { v.push(i / steps, -1, 0, i / steps, 1, 0); if (i) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2); }
    g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3)); g.setIndex(idx); this.buf = new THREE.InstancedInterleavedBuffer(this.data, STRIDE); this.buf.setUsage(THREE.DynamicDrawUsage); let o = 0; for (const [k, z] of [["aP0", 3], ["aT0", 3], ["aP1", 3], ["aT1", 3], ["aS", 4], ["aC0", 3], ["aC1", 3], ["aW", 2]] as const) { g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buf, z, o)); o += z; } this.mesh.geometry = g;
  }
  begin() { this.at = 0; }
  put(p0: number[], t0: number[], p1: number[], t1: number[], s0: number, s1: number, len: number, born: number, c0: THREE.Color, c1: THREE.Color, wide: number, hot: number) { const d = this.data; let i = this.at; for (const v of [p0, t0, p1, t1]) { d[i++] = v[0]; d[i++] = v[1]; d[i++] = v[2]; } d[i++] = s0; d[i++] = s1; d[i++] = len; d[i++] = born; d[i++] = c0.r; d[i++] = c0.g; d[i++] = c0.b; d[i++] = c1.r; d[i++] = c1.g; d[i++] = c1.b; d[i++] = wide; d[i++] = hot; this.at = i; }
  end() { (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.at / STRIDE; if (this.buf) this.buf.needsUpdate = true; }
  dispose() { this.mesh.geometry.dispose(); this.mat.dispose(); }
}
