import { Mesh, Vec2, recomputeNormals, compact } from './mesh';
const req = (c: boolean, msg: string) => { if (!c) throw new RangeError(msg); };
const mk = (pos: number[], idx: number[], uv?: number[], nor?: number[]): Mesh => {
  const m: Mesh = { positions: Float32Array.from(pos), indices: Uint32Array.from(idx), uvs: uv && Float32Array.from(uv) };
  return nor ? { ...m, normals: Float32Array.from(nor) } : recomputeNormals(m);
};
/** UV sphere: P(u,v) = r(-cos(2πu)sin(πv), cos(πv), sin(2πu)sin(πv)). Seam/pole vertices are duplicated for UVs: weld() for watertight topology. */
export function sphere(radius = 1, wSeg = 32, hSeg = 16): Mesh {
  req(radius > 0 && wSeg >= 3 && hSeg >= 2, 'sphere: radius>0, widthSegments>=3, heightSegments>=2');
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let iy = 0; iy <= hSeg; iy++) for (let ix = 0; ix <= wSeg; ix++) {
    const u = ix / wSeg, v = iy / hSeg, th = u * 2 * Math.PI, ph = v * Math.PI;
    const x = -Math.cos(th) * Math.sin(ph), y = Math.cos(ph), z = Math.sin(th) * Math.sin(ph);
    pos.push(x * radius, y * radius, z * radius); nor.push(x, y, z); uv.push(u, 1 - v);
  }
  for (let iy = 0; iy < hSeg; iy++) for (let ix = 0; ix < wSeg; ix++) {
    const a = iy * (wSeg + 1) + ix, b = a + wSeg + 1, d = a + 1, c = b + 1;
    if (iy !== 0) idx.push(a, b, d); if (iy !== hSeg - 1) idx.push(b, c, d); // skip pole-degenerate triangles
  }
  return mk(pos, idx, uv, nor);
}
/** Cylinder / cone (radiusTop = 0) / frustum, capped. */
export function cylinder(rTop = 1, rBot = 1, height = 2, seg = 32): Mesh {
  req(rTop >= 0 && rBot >= 0 && rTop + rBot > 0 && height > 0 && seg >= 3, 'cylinder: radii>=0 (not both 0), height>0, segments>=3');
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], h = height / 2;
  for (const [r, y] of [[rTop, h], [rBot, -h]]) for (let i = 0; i <= seg; i++) { const t = (2 * Math.PI * i) / seg; pos.push(r * Math.sin(t), y, r * Math.cos(t)); uv.push(i / seg, y > 0 ? 1 : 0); }
  const T = (i: number) => i, B = (i: number) => seg + 1 + i;
  pos.push(0, h, 0, 0, -h, 0); uv.push(.5, .5, .5, .5); const ct = 2 * (seg + 1), cb = ct + 1;
  for (let i = 0; i < seg; i++) {
    if (rTop > 0) idx.push(T(i), B(i), T(i + 1)); if (rBot > 0) idx.push(B(i), B(i + 1), T(i + 1));
    if (rTop > 0) idx.push(ct, T(i), T(i + 1)); if (rBot > 0) idx.push(cb, B(i + 1), B(i));
  }
  return compact(mk(pos, idx, uv)); // drops apex-ring / unused cap-centre vertices for cones
}
export const cone = (r = 1, h = 2, seg = 32) => cylinder(0, r, h, seg);
/** Torus: P = ((R + r cos φ) cos θ, r sin φ, (R + r cos φ) sin θ). */
export function torus(R = 1, r = 0.35, radial = 32, tubular = 16): Mesh {
  req(R > 0 && r > 0 && radial >= 3 && tubular >= 3, 'torus: R>0, r>0, segments>=3');
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= radial; i++) for (let j = 0; j <= tubular; j++) {
    const th = (2 * Math.PI * i) / radial, ph = (2 * Math.PI * j) / tubular;
    pos.push((R + r * Math.cos(ph)) * Math.cos(th), r * Math.sin(ph), (R + r * Math.cos(ph)) * Math.sin(th)); uv.push(i / radial, j / tubular);
  }
  for (let i = 0; i < radial; i++) for (let j = 0; j < tubular; j++) {
    const a = i * (tubular + 1) + j, b = a + tubular + 1, d = a + 1, c = b + 1; idx.push(a, d, b, b, d, c);
  }
  return mk(pos, idx, uv);
}
/** Subdivided XZ plane (normal +Y); optional height function y = f(x, z). */
export function plane(w = 2, h = 2, sx = 8, sy = 8, fn?: (x: number, z: number) => number): Mesh {
  req(w > 0 && h > 0 && sx >= 1 && sy >= 1, 'plane: size>0, segments>=1');
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let iy = 0; iy <= sy; iy++) for (let ix = 0; ix <= sx; ix++) { const x = (ix / sx - 0.5) * w, z = (iy / sy - 0.5) * h; pos.push(x, fn ? fn(x, z) : 0, z); uv.push(ix / sx, iy / sy); }
  for (let iy = 0; iy < sy; iy++) for (let ix = 0; ix < sx; ix++) { const a = iy * (sx + 1) + ix, b = a + sx + 1, d = a + 1, c = b + 1; idx.push(a, b, d, d, b, c); }
  return mk(pos, idx, uv);
}
// ---- Noise: hashed lattice value noise, smoothstep-interpolated, summed as fBm ----
const hash = (x: number, y: number, s: number) => { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export function valueNoise(x: number, y: number, seed = 0) {
  const x0 = Math.floor(x), y0 = Math.floor(y), f = (t: number) => t * t * (3 - 2 * t), fx = f(x - x0), fy = f(y - y0);
  const a = hash(x0, y0, seed), b = hash(x0 + 1, y0, seed), c = hash(x0, y0 + 1, seed), d = hash(x0 + 1, y0 + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
export function fbm(x: number, y: number, seed = 0, octaves = 5, lacunarity = 2, gain = 0.5) {
  let s = 0, amp = 1, fr = 1, norm = 0;
  for (let o = 0; o < octaves; o++) { s += amp * valueNoise(x * fr, y * fr, seed + o); norm += amp; amp *= gain; fr *= lacunarity; }
  return s / norm;
}
export function terrain(size = 6, seg = 64, amplitude = 1, frequency = 0.5, seed = 1, octaves = 5): Mesh {
  req(amplitude >= 0 && octaves >= 1, 'terrain: amplitude>=0, octaves>=1');
  return plane(size, size, seg, seg, (x, z) => amplitude * (fbm(x * frequency, z * frequency, seed, octaves) - 0.5) * 2);
}
// ---- Polygon triangulation (ear clipping, O(n^2)) ----
const cross = (a: Vec2, b: Vec2, c: Vec2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
export const polygonArea = (p: Vec2[]) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + (a[0] * b[1] - b[0] * a[1]) / 2; }, 0);
const inTri = (p: Vec2, a: Vec2, b: Vec2, c: Vec2) => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
/** Returns triangle index triples (CCW) into `poly`. Simple (non-self-intersecting) polygons without holes. */
export function triangulatePolygon(poly: Vec2[]): number[] {
  const n = poly.length; req(n >= 3, 'polygon needs >= 3 vertices');
  req(poly.every(p => Number.isFinite(p[0]) && Number.isFinite(p[1])), 'polygon has non-finite coordinates');
  const idx = [...Array(n).keys()]; if (polygonArea(poly) < 0) idx.reverse();
  const out: number[] = [];
  while (idx.length > 3) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
      if (cross(poly[ia], poly[ib], poly[ic]) <= 1e-12) continue; // reflex or collinear
      if (idx.some(k => k !== ia && k !== ib && k !== ic && inTri(poly[k], poly[ia], poly[ib], poly[ic]))) continue;
      out.push(ia, ib, ic); idx.splice(i, 1); clipped = true; break;
    }
    if (!clipped) throw new Error('Triangulation failed: polygon is probably self-intersecting or degenerate');
  }
  out.push(...idx); return out;
}
/** Extrude a simple polygon along +Z: ear-clipped caps + one quad per edge. Watertight (shared ring vertices). */
export function extrude(polyIn: Vec2[], depth = 1): Mesh {
  req(depth > 0 && Number.isFinite(depth), 'extrude: depth must be > 0');
  const poly = polygonArea(polyIn) < 0 ? [...polyIn].reverse() : polyIn, n = poly.length, tris = triangulatePolygon(poly);
  const pos: number[] = []; for (const z of [0, depth]) for (const [x, y] of poly) pos.push(x, y, z);
  const idx: number[] = [];
  for (let i = 0; i < tris.length; i += 3) { idx.push(tris[i] + n, tris[i + 1] + n, tris[i + 2] + n); idx.push(tris[i], tris[i + 2], tris[i + 1]); }
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; idx.push(i, j, j + n, i, j + n, i + n); }
  return mk(pos, idx);
}
