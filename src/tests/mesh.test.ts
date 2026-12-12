import { describe, it, expect } from 'vitest';
import { sphere, cylinder, cone, torus, plane, terrain, extrude, triangulatePolygon, polygonArea } from '../lib/generators';
import { Mesh, weld, repair, fixWinding, removeDegenerate, subdivide, smooth, simplify, recomputeNormals, signedVolume, bbox } from '../lib/mesh';
import { validate } from '../lib/topology';
import { toOBJ, toSTL, toGLB } from '../lib/exporters';
import { makeDefective } from '../lib/demo';
const closed = (m: Mesh) => validate(weld(m));
describe('generators', () => {
  it('produce valid index data, normals and UVs', () => {
    for (const m of [sphere(1, 12, 8), cylinder(1, 1, 2, 12), cone(1, 2, 12), torus(1, .3, 12, 8), plane(2, 2, 4, 4), terrain(4, 16, 1)]) {
      const r = validate(m); expect(r.invalidIndices).toBe(0); expect(r.degenerateFaces).toBe(0); expect(r.invalidNormals).toBe(0); expect(m.uvs!.length / 2).toBe(m.positions.length / 3);
    }
  });
  it('welded sphere is closed, genus 0, outward facing (Euler χ=2)', () => {
    const r = closed(sphere(1, 16, 10)); expect(r.closedManifold).toBe(true); expect(r.eulerCharacteristic).toBe(2); expect(r.components).toBe(1);
    expect(signedVolume(weld(sphere(1, 64, 32)))).toBeCloseTo((4 / 3) * Math.PI, 1);
  });
  it('welded cylinder, cone, torus closed with correct χ and outward winding', () => {
    for (const [m, chi] of [[cylinder(1, 1, 2, 12), 2], [cone(1, 2, 12), 2], [torus(1, .3, 12, 8), 0]] as [Mesh, number][]) {
      const w = weld(m); const r = validate(w); expect(r.closedManifold).toBe(true); expect(r.eulerCharacteristic).toBe(chi); expect(signedVolume(w)).toBeGreaterThan(0);
    }
  });
  it('plane is an open manifold with expected counts', () => { const m = plane(2, 2, 4, 3); expect(m.indices.length / 3).toBe(24); const r = validate(m); expect(r.boundaryEdges).toBe(14); expect(r.inconsistentWinding).toBe(0); });
  it('terrain height is bounded by amplitude and deterministic per seed', () => {
    const a = terrain(4, 16, 0.5, .5, 3), b = terrain(4, 16, 0.5, .5, 3), c = terrain(4, 16, 0.5, .5, 4); const bb = bbox(a);
    expect(bb.max[1]).toBeLessThanOrEqual(0.5); expect(bb.min[1]).toBeGreaterThanOrEqual(-0.5); expect(a.positions).toEqual(b.positions); expect(a.positions).not.toEqual(c.positions);
  });
  it('ear clipping covers polygon area (concave + CW input)', () => {
    const L: [number, number][] = [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]].reverse() as [number, number][];
    const t = triangulatePolygon(L); expect(t.length / 3).toBe(4);
    let s = 0; for (let i = 0; i < t.length; i += 3) s += polygonArea([L[t[i]], L[t[i + 1]], L[t[i + 2]]]); expect(s).toBeCloseTo(3);
  });
  it('extrusion is closed with volume = area × depth', () => {
    const e = extrude([[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]], 2); expect(validate(e).closedManifold).toBe(true); expect(signedVolume(e)).toBeCloseTo(6);
  });
  it('rejects invalid parameters', () => { expect(() => sphere(-1)).toThrow(); expect(() => extrude([[0, 0], [1, 1]], 1)).toThrow(); expect(() => triangulatePolygon([[0, 0], [1, 0], [2, 0], [3, 0]])).toThrow(); });
});
describe('topology validation detects real defects', () => {
  const tri = (idx: number[], n = 4): Mesh => ({ positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 1, 1].slice(0, n * 3)), indices: Uint32Array.from(idx) });
  it('single triangle: 3 boundary edges', () => expect(validate(tri([0, 1, 2], 3)).boundaryEdges).toBe(3));
  it('non-manifold fin: three faces on one edge', () => { const m = tri([0, 1, 2, 0, 1, 3, 1, 0, 4], 5); expect(validate(m).nonManifoldEdges).toBe(1); });
  it('inconsistent winding', () => expect(validate(tri([0, 1, 2, 0, 1, 3], 4)).inconsistentWinding).toBe(1));
  it('degenerate, invalid index, isolated, normals', () => {
    expect(validate(tri([0, 0, 1], 3)).degenerateFaces).toBe(1); expect(validate(tri([0, 1, 9], 3)).invalidIndices).toBe(1);
    expect(validate(tri([0, 1, 2], 4)).isolatedVertices).toBe(1); expect(validate(tri([0, 1, 2], 3)).invalidNormals).toBe(3);
  });
  it('connected components', () => { const m: Mesh = { positions: new Float32Array(18).map((_, i) => (i % 3 === 0 ? i * 0.1 : i % 3 === 1 ? (i % 2) : 0)), indices: Uint32Array.from([0, 1, 2, 3, 4, 5]) }; expect(validate(m).components).toBe(2); });
  it('reports defects injected into the demo sphere', () => {
    const r = validate(makeDefective()); expect(r.duplicateVertices).toBeGreaterThan(0); expect(r.degenerateFaces).toBe(2); expect(r.isolatedVertices).toBeGreaterThan(0); expect(r.invalidNormals).toBeGreaterThan(0); expect(r.closedManifold).toBe(false);
  });
});
describe('repair & processing', () => {
  it('repair pipeline yields a clean closed manifold', () => {
    const r = validate(repair(makeDefective())); expect(r.issues).toEqual([]); expect(r.closedManifold).toBe(true); expect(r.eulerCharacteristic).toBe(2);
  });
  it('weld reduces vertices and preserves bbox', () => { const s = sphere(1, 16, 10), w = weld(s); expect(w.positions.length).toBeLessThan(s.positions.length); const a = bbox(s), b = bbox(w); a.max.forEach((v, i) => expect(b.max[i]).toBeCloseTo(v)); });
  it('fixWinding flips an inverted closed mesh outward', () => { const w = weld(sphere(1, 12, 8)); const inv = { ...w, indices: Uint32Array.from(w.indices, (_, i) => w.indices[i - (i % 3) + ((3 - (i % 3)) % 3)]) }; expect(signedVolume(inv)).toBeLessThan(0); expect(signedVolume(fixWinding(inv))).toBeGreaterThan(0); });
  it('removeDegenerate drops zero-area faces', () => expect(removeDegenerate({ positions: Float32Array.from([0, 0, 0, 1, 0, 0, 2, 0, 0, 0, 1, 0]), indices: Uint32Array.from([0, 1, 2, 0, 1, 3]) }).indices.length).toBe(3));
  it('subdivide: T×4, stays closed manifold', () => { const w = weld(sphere(1, 8, 6)), s = subdivide(w, 1); expect(s.indices.length).toBe(w.indices.length * 4); expect(validate(s).closedManifold).toBe(true); expect(validate(s).eulerCharacteristic).toBe(2); });
  it('recomputeNormals gives unit normals', () => { const n = recomputeNormals(plane(1, 1, 2, 2)).normals!; expect(n[1]).toBeCloseTo(1); });
  it('smoothing reduces terrain roughness', () => { const t = terrain(4, 16, 1, 1, 2); const sm = smooth(t, 5); const range = (m: Mesh) => { const b = bbox(m); return b.max[1] - b.min[1]; }; expect(range(sm)).toBeLessThan(range(t)); });
  it('simplify reduces triangles and keeps bbox approximately', () => { const t = terrain(6, 64, 1, .5, 1), s = simplify(t, 16); expect(s.indices.length).toBeLessThan(t.indices.length / 4); expect(validate(s).invalidIndices).toBe(0); expect(bbox(s).max[0]).toBeGreaterThan(2.5); });
});
describe('exporters', () => {
  const m = weld(sphere(1, 8, 6)), T = m.indices.length / 3, V = m.positions.length / 3;
  it('OBJ', () => { const o = toOBJ(m); expect(o.split('\n').filter(l => l.startsWith('v ')).length).toBe(V); expect(o.split('\n').filter(l => l.startsWith('f ')).length).toBe(T); });
  it('STL', () => { const b = toSTL(m); expect(b.byteLength).toBe(84 + 50 * T); expect(new DataView(b).getUint32(80, true)).toBe(T); });
  it('GLB', () => { const b = toGLB(m), dv = new DataView(b); expect(dv.getUint32(0, true)).toBe(0x46546c67); expect(dv.getUint32(8, true)).toBe(b.byteLength);
    const jl = dv.getUint32(12, true), j = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 20, jl))); expect(j.accessors[0].count).toBe(V); expect(b.byteLength % 4).toBe(0); });
  it('empty / invalid geometry throws', () => { const e: Mesh = { positions: new Float32Array(0), indices: new Uint32Array(0) }; for (const f of [toOBJ, toSTL, toGLB]) expect(() => f(e)).toThrow(/empty/i); expect(() => toSTL({ positions: new Float32Array(9), indices: Uint32Array.from([0, 1, 7]) })).toThrow(/Invalid index/); });
});
