import { Mesh, repair, simplify, weld } from './mesh';
import { sphere, terrain } from './generators';
/** Sphere with real, injected defects: UV-seam duplicate vertices, 3 flipped faces, 2 degenerate faces, 1 isolated vertex, 1 NaN normal. */
export function makeDefective(): Mesh {
  const b = sphere(1, 16, 10), idx = Array.from(b.indices), pos = Array.from(b.positions), nor = Array.from(b.normals!), uv = Array.from(b.uvs!);
  for (const f of [5, 40, 77]) { const t = idx[f * 3 + 1]; idx[f * 3 + 1] = idx[f * 3 + 2]; idx[f * 3 + 2] = t; }
  idx.push(10, 10, 11, 30, 31, 30);
  pos.push(5, 5, 5); nor.push(0, 0, 0); uv.push(0, 0);
  nor[20 * 3] = NaN;
  return { positions: Float32Array.from(pos), normals: Float32Array.from(nor), uvs: Float32Array.from(uv), indices: Uint32Array.from(idx) };
}
export interface Params { seg: number; amp: number; seed: number; cells: number }
export interface Item { mesh: Mesh; label: string; x: number }
export const SCENES = ['Sphere', 'Defective', 'Repaired', 'Terrain', 'Simplify'] as const;
export function makeScene(name: string, p: Params): Item[] {
  switch (name) {
    case 'Sphere': return [{ mesh: weld(sphere(1, p.seg, Math.max(2, Math.round(p.seg / 2)))), label: `Sphere ${p.seg}x${Math.round(p.seg / 2)}`, x: 0 }];
    case 'Defective': return [{ mesh: makeDefective(), label: 'Defective sphere', x: 0 }];
    case 'Repaired': return [{ mesh: makeDefective(), label: 'Before repair', x: -1.6 }, { mesh: repair(makeDefective()), label: 'After repair', x: 1.6 }];
    case 'Terrain': return [{ mesh: terrain(6, 64, p.amp, 0.5, p.seed), label: 'Terrain 64x64', x: 0 }];
    default: { const t = terrain(6, 64, p.amp, 0.5, p.seed); return [{ mesh: t, label: 'Original', x: -3.6 }, { mesh: simplify(t, p.cells), label: `Simplified (${p.cells} cells)`, x: 3.6 }]; }
  }
}
