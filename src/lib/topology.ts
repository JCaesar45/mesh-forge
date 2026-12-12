import { Mesh, edgeKey, triArea, vertexCount } from './mesh';
export interface Report {
  vertexCount: number; triangleCount: number; edgeCount: number;
  invalidIndices: number; degenerateFaces: number; duplicateVertices: number; nonManifoldEdges: number; boundaryEdges: number;
  inconsistentWinding: number; isolatedVertices: number; invalidNormals: number; components: number; eulerCharacteristic: number;
  closedManifold: boolean; issues: string[];
}
/** Index-level topology analysis. Edge table stores [forward, backward] uses per undirected edge:
 *  1 use = boundary, >2 = non-manifold, 2 uses in the same direction = inconsistent winding. */
export function validate(m: Mesh, tol = 1e-5): Report {
  const N = vertexCount(m), F = Math.floor(m.indices.length / 3), used = new Uint8Array(N), parent = Int32Array.from({ length: N }, (_, i) => i);
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const edges = new Map<number, [number, number]>(); let invalid = 0, degen = 0, goodFaces = 0;
  for (let f = 0; f < F; f++) {
    const t = [m.indices[f * 3], m.indices[f * 3 + 1], m.indices[f * 3 + 2]];
    if (t.some(i => i >= N)) { invalid++; continue; }
    t.forEach(i => (used[i] = 1)); parent[find(t[0])] = find(t[1]); parent[find(t[1])] = find(t[2]);
    if (t[0] === t[1] || t[1] === t[2] || t[0] === t[2] || !(triArea(m.positions, t[0], t[1], t[2]) > 1e-12)) { degen++; continue; }
    goodFaces++;
    for (let e = 0; e < 3; e++) { const u = t[e], v = t[(e + 1) % 3], k = edgeKey(u, v, N); const r = edges.get(k) ?? [0, 0]; r[u < v ? 0 : 1]++; edges.set(k, r); }
  }
  let nonManifold = 0, boundary = 0, inconsistent = 0;
  edges.forEach(([a, b]) => { const c = a + b; if (c > 2) nonManifold++; else if (c === 1) boundary++; else if (a !== 1) inconsistent++; });
  let isolated = 0, usedCount = 0; const roots = new Set<number>();
  for (let i = 0; i < N; i++) if (!used[i]) isolated++; else { usedCount++; roots.add(find(i)); }
  let badNormals = 0;
  if (!m.normals) badNormals = N;
  else if (m.normals.length !== m.positions.length) badNormals = N;
  else for (let i = 0; i < N; i++) { const l = Math.hypot(m.normals[i * 3], m.normals[i * 3 + 1], m.normals[i * 3 + 2]); if (!Number.isFinite(l) || Math.abs(l - 1) > 0.01) badNormals++; }
  const dup = (() => { const s = new Set<string>(); for (let i = 0; i < N; i++) s.add(`${Math.round(m.positions[i * 3] / tol)},${Math.round(m.positions[i * 3 + 1] / tol)},${Math.round(m.positions[i * 3 + 2] / tol)}`); return N - s.size; })();
  const r: Report = { vertexCount: N, triangleCount: F, edgeCount: edges.size, invalidIndices: invalid, degenerateFaces: degen, duplicateVertices: dup, nonManifoldEdges: nonManifold, boundaryEdges: boundary,
    inconsistentWinding: inconsistent, isolatedVertices: isolated, invalidNormals: badNormals, components: roots.size, eulerCharacteristic: usedCount - edges.size + goodFaces,
    closedManifold: false, issues: [] };
  r.closedManifold = boundary === 0 && nonManifold === 0 && inconsistent === 0 && invalid === 0 && goodFaces > 0;
  const add = (c: number, s: string) => { if (c > 0) r.issues.push(`${c} ${s}`); };
  add(invalid, 'faces with invalid indices'); add(degen, 'degenerate faces'); add(dup, 'duplicate vertices'); add(nonManifold, 'non-manifold edges');
  add(boundary, 'open boundary edges'); add(inconsistent, 'edges with inconsistent winding'); add(isolated, 'isolated vertices'); add(badNormals, 'invalid/missing normals');
  return r;
}
