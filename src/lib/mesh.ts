export interface Mesh { positions: Float32Array; indices: Uint32Array; normals?: Float32Array; uvs?: Float32Array }
export type Vec2 = [number, number];
export const vertexCount = (m: Mesh) => m.positions.length / 3;
export const triCount = (m: Mesh) => Math.floor(m.indices.length / 3);
export const memoryBytes = (m: Mesh) => m.positions.byteLength + m.indices.byteLength + (m.normals?.byteLength ?? 0) + (m.uvs?.byteLength ?? 0);
export function bbox(m: Mesh) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.positions.length; i += 3) for (let k = 0; k < 3; k++) { const v = m.positions[i + k]; if (v < min[k]) min[k] = v; if (v > max[k]) max[k] = v; }
  return { min, max };
}
export const edgeKey = (a: number, b: number, n: number) => (a < b ? a * n + b : b * n + a);

/** Area-weighted vertex normals: n_v = normalize(sum over incident faces of (e1 x e2)); the cross-product magnitude is 2*area. */
export function recomputeNormals(m: Mesh): Mesh {
  const n = new Float32Array(m.positions.length), p = m.positions;
  for (let t = 0; t + 2 < m.indices.length; t += 3) {
    const a = m.indices[t] * 3, b = m.indices[t + 1] * 3, c = m.indices[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const o of [a, b, c]) { n[o] += nx; n[o + 1] += ny; n[o + 2] += nz; }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return { ...m, normals: n };
}

function gather(src: Float32Array | undefined, keep: number[], s: number) {
  if (!src) return undefined;
  const o = new Float32Array(keep.length * s);
  keep.forEach((v, i) => { for (let j = 0; j < s; j++) o[i * s + j] = src[v * s + j]; });
  return o;
}
function reindex(m: Mesh, keep: number[], remap: ArrayLike<number>): Mesh {
  const idx: number[] = [];
  for (let t = 0; t + 2 < m.indices.length; t += 3) {
    const a = remap[m.indices[t]], b = remap[m.indices[t + 1]], c = remap[m.indices[t + 2]];
    if (a !== b && b !== c && a !== c) idx.push(a, b, c); // drop triangles collapsed by the remap
  }
  return { positions: gather(m.positions, keep, 3)!, normals: gather(m.normals, keep, 3), uvs: gather(m.uvs, keep, 2), indices: Uint32Array.from(idx) };
}
const quant = (p: Float32Array, i: number, tol: number) => `${Math.round(p[i * 3] / tol)},${Math.round(p[i * 3 + 1] / tol)},${Math.round(p[i * 3 + 2] / tol)}`;

/** Vertex welding: spatial hash on positions quantised to `tol`; first vertex of each cell wins. O(n). */
export function weld(m: Mesh, tol = 1e-5): Mesh {
  const map = new Map<string, number>(), N = vertexCount(m), remap = new Uint32Array(N), keep: number[] = [];
  for (let i = 0; i < N; i++) {
    const k = quant(m.positions, i, tol); let r = map.get(k);
    if (r === undefined) { r = keep.length; map.set(k, r); keep.push(i); }
    remap[i] = r;
  }
  return reindex(m, keep, remap);
}
export function countDuplicates(m: Mesh, tol = 1e-5) {
  const s = new Set<string>(); for (let i = 0; i < vertexCount(m); i++) s.add(quant(m.positions, i, tol));
  return vertexCount(m) - s.size;
}
/** Removes unreferenced vertices. */
export function compact(m: Mesh): Mesh {
  const N = vertexCount(m), used = new Uint8Array(N), remap = new Uint32Array(N), keep: number[] = [];
  for (const i of m.indices) if (i < N) used[i] = 1;
  for (let i = 0; i < N; i++) if (used[i]) { remap[i] = keep.length; keep.push(i); }
  return reindex(m, keep, remap);
}
export function triArea(p: Float32Array, a: number, b: number, c: number) {
  const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
  const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
  return 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
}
/** Drops zero-area / repeated-index triangles, then unreferenced vertices. */
export function removeDegenerate(m: Mesh, eps = 1e-12): Mesh {
  const idx: number[] = [];
  for (let t = 0; t + 2 < m.indices.length; t += 3) {
    const [a, b, c] = [m.indices[t], m.indices[t + 1], m.indices[t + 2]];
    if (a !== b && b !== c && a !== c && triArea(m.positions, a, b, c) > eps) idx.push(a, b, c);
  }
  return compact({ ...m, indices: Uint32Array.from(idx) });
}

/** Consistent winding: BFS across manifold edges; a neighbour that traverses the shared edge in the SAME direction is flipped.
 *  Each closed component is then oriented outward using the sign of its signed volume (divergence theorem). */
export function fixWinding(m: Mesh): Mesh {
  const F = triCount(m), N = vertexCount(m), idx = Uint32Array.from(m.indices), p = m.positions;
  const ef = new Map<number, number[]>();
  for (let f = 0; f < F; f++) for (let e = 0; e < 3; e++) {
    const k = edgeKey(idx[f * 3 + e], idx[f * 3 + (e + 1) % 3], N); const l = ef.get(k); if (l) l.push(f); else ef.set(k, [f]);
  }
  const hasDir = (f: number, u: number, v: number) => { for (let e = 0; e < 3; e++) if (idx[f * 3 + e] === u && idx[f * 3 + (e + 1) % 3] === v) return true; return false; };
  const comp = new Int32Array(F).fill(-1); let nc = 0; const open = new Set<number>();
  for (let s = 0; s < F; s++) {
    if (comp[s] >= 0) continue; comp[s] = nc; const q = [s];
    while (q.length) {
      const f = q.pop()!;
      for (let e = 0; e < 3; e++) {
        const u = idx[f * 3 + e], v = idx[f * 3 + (e + 1) % 3], fs = ef.get(edgeKey(u, v, N))!;
        if (fs.length === 1) open.add(nc);
        if (fs.length !== 2) continue;
        const g = fs[0] === f ? fs[1] : fs[0]; if (comp[g] >= 0) continue; comp[g] = nc;
        if (hasDir(g, u, v)) { const t = idx[g * 3 + 1]; idx[g * 3 + 1] = idx[g * 3 + 2]; idx[g * 3 + 2] = t; }
        q.push(g);
      }
    }
    nc++;
  }
  const vol = new Float64Array(nc);
  for (let f = 0; f < F; f++) {
    const a = idx[f * 3] * 3, b = idx[f * 3 + 1] * 3, c = idx[f * 3 + 2] * 3;
    vol[comp[f]] += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6;
  }
  for (let f = 0; f < F; f++) if (!open.has(comp[f]) && vol[comp[f]] < 0) { const t = idx[f * 3 + 1]; idx[f * 3 + 1] = idx[f * 3 + 2]; idx[f * 3 + 2] = t; }
  return recomputeNormals({ ...m, indices: idx });
}
export function signedVolume(m: Mesh) {
  let v = 0; const p = m.positions;
  for (let t = 0; t + 2 < m.indices.length; t += 3) {
    const a = m.indices[t] * 3, b = m.indices[t + 1] * 3, c = m.indices[t + 2] * 3;
    v += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6;
  }
  return v;
}
/** 1-to-4 midpoint subdivision (linear, non-interpolating): T -> 4T, V -> V + E. */
export function subdivide(m: Mesh, levels = 1): Mesh {
  let cur = m;
  for (let l = 0; l < levels; l++) {
    const pos = Array.from(cur.positions), uv = cur.uvs ? Array.from(cur.uvs) : undefined, N = vertexCount(cur), cache = new Map<number, number>(), out: number[] = [];
    const mid = (a: number, b: number) => {
      const k = edgeKey(a, b, N); let r = cache.get(k);
      if (r === undefined) { r = pos.length / 3; for (let j = 0; j < 3; j++) pos.push((pos[a * 3 + j] + pos[b * 3 + j]) / 2); if (uv) for (let j = 0; j < 2; j++) uv.push((uv[a * 2 + j] + uv[b * 2 + j]) / 2); cache.set(k, r); }
      return r;
    };
    for (let t = 0; t + 2 < cur.indices.length; t += 3) {
      const a = cur.indices[t], b = cur.indices[t + 1], c = cur.indices[t + 2], ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
    }
    cur = recomputeNormals({ positions: Float32Array.from(pos), indices: Uint32Array.from(out), uvs: uv && Float32Array.from(uv) });
  }
  return cur;
}
/** Laplacian smoothing: p_i += lambda * (mean(neighbours) - p_i). Weld first, or seams will tear. Shrinks closed meshes. */
export function smooth(m: Mesh, iterations = 1, lambda = 0.5): Mesh {
  const N = vertexCount(m), nb: Set<number>[] = Array.from({ length: N }, () => new Set<number>());
  for (let t = 0; t + 2 < m.indices.length; t += 3) for (let e = 0; e < 3; e++) { const a = m.indices[t + e], b = m.indices[t + (e + 1) % 3]; nb[a].add(b); nb[b].add(a); }
  let p = Float32Array.from(m.positions);
  for (let it = 0; it < iterations; it++) {
    const q = p.slice();
    for (let i = 0; i < N; i++) { if (!nb[i].size) continue; for (let j = 0; j < 3; j++) { let s = 0; nb[i].forEach(k => (s += p[k * 3 + j])); q[i * 3 + j] = p[i * 3 + j] + lambda * (s / nb[i].size - p[i * 3 + j]); } }
    p = q;
  }
  return recomputeNormals({ ...m, positions: p });
}
/** Vertex-clustering simplification: snap vertices to a uniform grid (`cells` along the longest axis), average each cluster, drop collapsed triangles. */
export function simplify(m: Mesh, cells = 16): Mesh {
  if (cells < 1) throw new Error('cells must be >= 1');
  const { min, max } = bbox(m), size = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / cells || 1;
  const map = new Map<string, number>(), sum: number[] = [], cnt: number[] = [], N = vertexCount(m), remap = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    const k = [0, 1, 2].map(j => Math.floor((m.positions[i * 3 + j] - min[j]) / size)).join(',');
    let r = map.get(k); if (r === undefined) { r = cnt.length; map.set(k, r); sum.push(0, 0, 0); cnt.push(0); }
    for (let j = 0; j < 3; j++) sum[r * 3 + j] += m.positions[i * 3 + j]; cnt[r]++; remap[i] = r;
  }
  const positions = new Float32Array(sum.length); for (let r = 0; r < cnt.length; r++) for (let j = 0; j < 3; j++) positions[r * 3 + j] = sum[r * 3 + j] / cnt[r];
  const idx: number[] = [];
  for (let t = 0; t + 2 < m.indices.length; t += 3) { const a = remap[m.indices[t]], b = remap[m.indices[t + 1]], c = remap[m.indices[t + 2]]; if (a !== b && b !== c && a !== c) idx.push(a, b, c); }
  return compact(recomputeNormals({ positions, indices: Uint32Array.from(idx) }));
}
/** Full repair pipeline: weld -> remove degenerate/isolated -> fix winding -> recompute normals. */
export const repair = (m: Mesh): Mesh => fixWinding(removeDegenerate(weld(m)));
