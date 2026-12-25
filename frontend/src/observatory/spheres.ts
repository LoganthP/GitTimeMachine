/** Balls drawn as lit discs that face the viewer: two triangles each instead of hundreds, round at every distance. */
import * as THREE from "three";
const vert = /* glsl */ `
  attribute vec4 aAt; attribute vec3 aCol; varying vec2 vUv; varying vec3 vCol; varying float vDepth;
  void main() { vUv = position.xy; vCol = aCol; vec4 c = modelViewMatrix * vec4(aAt.xyz, 1.0); float r = aAt.w, d = max(0.001, length(c.xyz)), k = max(0.05, (d - r * 0.92) / d);
    // The disc stands at the front of the ball, so that cords end inside it, and is made smaller by as much as it is nearer.
    vec3 f = normalize(c.xyz), x = normalize(cross(f, vec3(0.0, 1.0, 0.0))), y = cross(x, f); c.xyz = c.xyz * k + (x * position.x + y * position.y) * r * k * 1.02; vDepth = d; gl_Position = r <= 0.0002 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * c; }`;
const frag = /* glsl */ `
  uniform vec3 uBg; uniform float uNear, uFar; uniform bool uDark; varying vec2 vUv; varying vec3 vCol; varying float vDepth;
  void main() { float q = dot(vUv, vUv); if (q > 1.0) discard; vec3 n = vec3(vUv, sqrt(1.0 - q)), l = normalize(vec3(-0.42, 0.72, 0.62)); float d = max(0.0, dot(n, l)), s = pow(max(0.0, dot(n, normalize(l + vec3(0.0, 0.0, 1.0)))), 34.0), rim = pow(1.0 - n.z, 2.6);
    vec3 c = uDark ? vCol * (0.26 + 0.86 * d) + s * 0.22 + vCol * rim * 0.34 : vCol * (0.5 + 0.62 * d) + s * 0.3 * (0.4 + vCol); c = mix(c, uBg, 0.92 * smoothstep(uNear, uFar, vDepth)); gl_FragColor = vec4(c, 1.0 - smoothstep(1.0 - max(0.02, fwidth(q)), 1.0, q));
    #include <colorspace_fragment>
  }`;
export class Spheres {
  mesh: THREE.Mesh; private at: THREE.InstancedBufferAttribute; private col: THREE.InstancedBufferAttribute; private geo = new THREE.InstancedBufferGeometry();
  static material = () => new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, alphaToCoverage: true, uniforms: { uBg: { value: new THREE.Color() }, uNear: { value: 400 }, uFar: { value: 4000 }, uDark: { value: true } } });
  constructor(public count: number, mat: THREE.ShaderMaterial) {
    this.geo.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); this.geo.setIndex([0, 1, 2, 0, 2, 3]); this.at = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, count) * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute; this.col = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, count) * 3), 3); this.geo.setAttribute("aAt", this.at); this.geo.setAttribute("aCol", this.col); this.geo.instanceCount = count; this.mesh = new THREE.Mesh(this.geo, mat); this.mesh.frustumCulled = false;
  }
  set(i: number, x: number, y: number, z: number, r: number) { const a = this.at.array as Float32Array; i *= 4; a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = r; }
  tint(i: number, c: THREE.Color) { const a = this.col.array as Float32Array; i *= 3; a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
  moved() { this.at.needsUpdate = true; } tinted() { this.col.needsUpdate = true; } dispose() { this.geo.dispose(); }
}
