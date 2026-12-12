# Procedural Mesh Forge
Geometry engine first, viewer second. All algorithms live in `src/lib` (no React/Three imports) and are covered by `src/tests`.

## Run
```
npm install
npm test         # vitest: generators, topology, repair, exports
npm run typecheck
npm run dev      # http://localhost:5173
```

## Architecture
| File | Responsibility |
|---|---|
| `lib/mesh.ts` | `Mesh` type (typed arrays), normals, weld, compact, degenerate removal, winding repair, subdivision, smoothing, simplification, stats |
| `lib/generators.ts` | sphere, cylinder/cone, torus, plane, value-noise fBm terrain, ear-clipping triangulation, extrusion |
| `lib/topology.ts` | `validate()` – all diagnostics are computed from the buffers |
| `lib/exporters.ts` | OBJ, binary STL, GLB 2.0 with validation of empty/invalid input |
| `lib/demo.ts` | demo scenes; defects are injected programmatically into a generated sphere |
| `App.tsx` | R3F viewport + diagnostics + export UI |

## Algorithms
- **Sphere / torus / cylinder**: parametric surfaces sampled on a grid; two triangles per quad; pole-degenerate triangles skipped. UV seams duplicate vertices on purpose – `weld()` makes them watertight. Winding verified by signed volume > 0.
- **Terrain**: y = A·(fBm(f·x, f·z) − ½)·2; fBm = Σ gainᵒ·valueNoise(lacᵒ·p) with hashed lattice values and smoothstep interpolation. Deterministic per seed.
- **Ear clipping**: normalise to CCW, repeatedly clip a convex vertex whose triangle contains no other vertex. O(n²). Throws on self-intersecting input.
- **Extrude**: CCW polygon → bottom and top rings (shared by caps and walls) → watertight, volume = area × depth.
- **Normals**: area-weighted face-normal accumulation.
- **Weld**: quantise positions to a tolerance grid, hash, remap indices, drop collapsed triangles. O(n).
- **Topology validation**: per undirected edge keep (forward, backward) use counts. 1 → boundary, >2 → non-manifold, 2 same-direction → inconsistent winding. Union-find gives connected components; Euler χ = V − E + F.
- **Winding repair**: BFS over manifold edges flipping neighbours that share an edge in the same direction; each closed component is then oriented outward by signed volume Σ p0·(p1×p2)/6.
- **Subdivision**: 1→4 midpoint (V+E vertices, 4T faces). Linear, so shapes are not rounded. **Smoothing**: Laplacian, shrinks closed meshes.
- **Simplification**: vertex clustering on a uniform grid; cluster centroids; collapsed triangles dropped. Fast and robust, not error-bounded (QEM would be the upgrade).
- **Memory**: byte length of all buffers.

## Known limitations
No Web Worker offloading, no vertex/edge/face picking or transform gizmo, no hole filling, no vertex-cache (Forsyth) reordering, ear clipping has no holes. Cylinder caps share ring vertices, so cap edges are smooth-shaded.
