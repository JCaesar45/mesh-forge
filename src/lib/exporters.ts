import { Mesh, bbox, triCount, vertexCount } from './mesh';
export function assertExportable(m: Mesh) {
  const N = vertexCount(m);
  if (N === 0 || triCount(m) === 0) throw new Error('Cannot export empty geometry');
  for (const i of m.indices) if (i >= N) throw new Error(`Invalid index ${i} (vertex count ${N})`);
  for (const v of m.positions) if (!Number.isFinite(v)) throw new Error('Geometry contains non-finite positions');
}
export function toOBJ(m: Mesh, name = 'mesh'): string {
  assertExportable(m); const L = [`# Procedural Mesh Forge`, `o ${name}`], N = vertexCount(m);
  for (let i = 0; i < N; i++) L.push(`v ${m.positions[i * 3]} ${m.positions[i * 3 + 1]} ${m.positions[i * 3 + 2]}`);
  if (m.uvs) for (let i = 0; i < N; i++) L.push(`vt ${m.uvs[i * 2]} ${m.uvs[i * 2 + 1]}`);
  if (m.normals) for (let i = 0; i < N; i++) L.push(`vn ${m.normals[i * 3]} ${m.normals[i * 3 + 1]} ${m.normals[i * 3 + 2]}`);
  const ref = (i: number) => { const k = i + 1; return m.uvs && m.normals ? `${k}/${k}/${k}` : m.uvs ? `${k}/${k}` : m.normals ? `${k}//${k}` : `${k}`; };
  for (let t = 0; t < m.indices.length; t += 3) L.push(`f ${ref(m.indices[t])} ${ref(m.indices[t + 1])} ${ref(m.indices[t + 2])}`);
  return L.join('\n') + '\n';
}
/** Binary STL: 80B header, u32 count, per tri: facet normal + 3 vertices (12 f32) + u16 attr = 50 bytes. */
export function toSTL(m: Mesh): ArrayBuffer {
  assertExportable(m); const T = triCount(m), buf = new ArrayBuffer(84 + 50 * T), dv = new DataView(buf), p = m.positions;
  dv.setUint32(80, T, true);
  for (let f = 0; f < T; f++) {
    const [a, b, c] = [m.indices[f * 3] * 3, m.indices[f * 3 + 1] * 3, m.indices[f * 3 + 2] * 3];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    let n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; const l = Math.hypot(n[0], n[1], n[2]) || 1; n = n.map(x => x / l);
    const vals = [...n, p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], p[c], p[c + 1], p[c + 2]]; let o = 84 + f * 50;
    for (const v of vals) { dv.setFloat32(o, v, true); o += 4; }
  }
  return buf;
}
/** GLB 2.0: JSON chunk + BIN chunk (POSITION, NORMAL, TEXCOORD_0, uint32 indices). */
export function toGLB(m: Mesh): ArrayBuffer {
  assertExportable(m);
  const views: object[] = [], acc: object[] = [], chunks: Uint8Array[] = []; let off = 0;
  const add = (arr: ArrayBufferView, target: number, type: string, ct: number, count: number, extra: object = {}) => {
    views.push({ buffer: 0, byteOffset: off, byteLength: arr.byteLength, target }); acc.push({ bufferView: views.length - 1, componentType: ct, count, type, ...extra });
    chunks.push(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength)); off += arr.byteLength; return acc.length - 1;
  };
  const N = vertexCount(m), bb = bbox(m), attributes: Record<string, number> = { POSITION: add(m.positions, 34962, 'VEC3', 5126, N, { min: bb.min, max: bb.max }) };
  if (m.normals) attributes.NORMAL = add(m.normals, 34962, 'VEC3', 5126, N);
  if (m.uvs) attributes.TEXCOORD_0 = add(m.uvs, 34962, 'VEC2', 5126, N);
  const indices = add(m.indices, 34963, 'SCALAR', 5125, m.indices.length);
  const json = { asset: { version: '2.0', generator: 'Procedural Mesh Forge' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes, indices, mode: 4 }] }], buffers: [{ byteLength: off }], bufferViews: views, accessors: acc };
  let js = new TextEncoder().encode(JSON.stringify(json)); if (js.length % 4) { const p = new Uint8Array(js.length + 4 - (js.length % 4)).fill(0x20); p.set(js); js = p; }
  const total = 12 + 8 + js.length + 8 + off, out = new ArrayBuffer(total), dv = new DataView(out), u8 = new Uint8Array(out);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, js.length, true); dv.setUint32(16, 0x4e4f534a, true); u8.set(js, 20);
  let o = 20 + js.length; dv.setUint32(o, off, true); dv.setUint32(o + 4, 0x004e4942, true); o += 8;
  for (const c of chunks) { u8.set(c, o); o += c.length; }
  return out;
}
