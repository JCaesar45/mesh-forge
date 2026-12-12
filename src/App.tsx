import { useMemo, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, Grid, GizmoHelper, GizmoViewport, PerspectiveCamera, OrthographicCamera } from '@react-three/drei';
import * as THREE from 'three';
import { Mesh, bbox, memoryBytes } from './lib/mesh';
import { validate } from './lib/topology';
import { toOBJ, toSTL, toGLB } from './lib/exporters';
import { SCENES, makeScene } from './lib/demo';

const toGeo = (m: Mesh) => {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
  if (m.normals) g.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3)); if (m.uvs) g.setAttribute('uv', new THREE.BufferAttribute(m.uvs, 2));
  g.setIndex(new THREE.BufferAttribute(m.indices, 1)); return g;
};
function MeshView({ mesh, x, wire, solid, verts }: { mesh: Mesh; x: number; wire: boolean; solid: boolean; verts: boolean }) {
  const geo = useMemo(() => toGeo(mesh), [mesh]);
  return <group position={[x, 0, 0]}>
    {solid && <mesh geometry={geo}><meshStandardMaterial color="#8ab4f8" polygonOffset polygonOffsetFactor={1} /></mesh>}
    {wire && <mesh geometry={geo}><meshBasicMaterial wireframe color="#101828" /></mesh>}
    {verts && <points geometry={geo}><pointsMaterial size={0.035} color="#f43f5e" /></points>}
  </group>;
}
const save = (name: string, data: BlobPart, type: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click(); URL.revokeObjectURL(a.href); };

export default function App() {
  const [scene, setScene] = useState<string>('Sphere'), [seg, setSeg] = useState(24), [amp, setAmp] = useState(1), [seed, setSeed] = useState(1), [cells, setCells] = useState(12);
  const [wire, setWire] = useState(true), [solid, setSolid] = useState(true), [verts, setVerts] = useState(false), [ortho, setOrtho] = useState(false), [light, setLight] = useState(1), [sel, setSel] = useState(0), [err, setErr] = useState('');
  const items = useMemo(() => makeScene(scene, { seg, amp, seed, cells }), [scene, seg, amp, seed, cells]);
  const reports = useMemo(() => items.map(i => ({ r: validate(i.mesh), bb: bbox(i.mesh), mem: memoryBytes(i.mesh) })), [items]);
  const cur = items[Math.min(sel, items.length - 1)];
  const doExport = (kind: 'obj' | 'stl' | 'glb') => { try { setErr(''); const n = cur.label.replace(/\W+/g, '_');
    if (kind === 'obj') save(`${n}.obj`, toOBJ(cur.mesh, n), 'text/plain'); else if (kind === 'stl') save(`${n}.stl`, toSTL(cur.mesh), 'model/stl'); else save(`${n}.glb`, toGLB(cur.mesh), 'model/gltf-binary');
  } catch (e) { setErr((e as Error).message); } };
  const Row = ({ l, v, set, min, max, step = 1 }: { l: string; v: number; set: (n: number) => void; min: number; max: number; step?: number }) =>
    <label style={{ display: 'block', margin: '6px 0' }}>{l}: {v}<input type="range" style={{ width: '100%' }} min={min} max={max} step={step} value={v} onChange={e => set(+e.target.value)} /></label>;
  return <div style={{ display: 'flex', height: '100vh', font: '13px system-ui', color: '#e5e7eb', background: '#0b1020' }}>
    <aside style={{ width: 330, padding: 12, overflow: 'auto', background: '#111827' }}>
      <h2 style={{ margin: '0 0 8px' }}>Procedural Mesh Forge</h2>
      <select value={scene} onChange={e => { setScene(e.target.value); setSel(0); }} style={{ width: '100%' }}>{SCENES.map(s => <option key={s}>{s}</option>)}</select>
      <Row l="Sphere segments" v={seg} set={setSeg} min={6} max={96} />
      <Row l="Terrain amplitude" v={amp} set={setAmp} min={0} max={3} step={0.1} />
      <Row l="Terrain seed" v={seed} set={setSeed} min={1} max={50} />
      <Row l="Simplify grid cells" v={cells} set={setCells} min={2} max={48} />
      <div>{([['Solid', solid, setSolid], ['Wireframe', wire, setWire], ['Vertices', verts, setVerts], ['Orthographic', ortho, setOrtho]] as const).map(([l, v, s]) =>
        <label key={l} style={{ marginRight: 10 }}><input type="checkbox" checked={v} onChange={e => s(e.target.checked)} />{l}</label>)}</div>
      <Row l="Light intensity" v={light} set={setLight} min={0} max={3} step={0.1} />
      <h3>Export</h3>
      <select value={Math.min(sel, items.length - 1)} onChange={e => setSel(+e.target.value)}>{items.map((i, k) => <option key={k} value={k}>{i.label}</option>)}</select>{' '}
      {(['obj', 'stl', 'glb'] as const).map(k => <button key={k} onClick={() => doExport(k)}>{k.toUpperCase()}</button>)}
      {err && <p style={{ color: '#f87171' }}>Export error: {err}</p>}
      <h3>Diagnostics</h3>
      {items.map((it, k) => { const { r, bb, mem } = reports[k]; return <div key={k} style={{ borderLeft: `4px solid ${r.issues.length ? '#ef4444' : '#22c55e'}`, padding: '2px 8px', margin: '8px 0' }}>
        <b>{it.label}</b><div>V {r.vertexCount} · F {r.triangleCount} · E {r.edgeCount} · χ {r.eulerCharacteristic} · parts {r.components}</div>
        <div>{(mem / 1024).toFixed(1)} KiB · bbox {bb.max.map((v, i) => (v - bb.min[i]).toFixed(2)).join(' × ')}</div>
        {r.issues.length ? r.issues.map(s => <div key={s} style={{ color: '#fca5a5' }}>✗ {s}</div>) : <div style={{ color: '#86efac' }}>✓ no issues{r.closedManifold ? ' · closed manifold' : ' · open surface (boundary edges are expected for terrain)'}</div>}
      </div>; })}
    </aside>
    <Canvas key={String(ortho)} style={{ flex: 1 }}>
      {ortho ? <OrthographicCamera makeDefault zoom={90} position={[6, 5, 8]} /> : <PerspectiveCamera makeDefault fov={50} position={[5, 4, 7]} />}
      <ambientLight intensity={0.4 * light} /><directionalLight position={[5, 8, 5]} intensity={1.5 * light} />
      <Grid infiniteGrid position={[0, -1.2, 0]} /><axesHelper args={[2]} />
      {items.map((i, k) => <MeshView key={k} mesh={i.mesh} x={i.x} wire={wire} solid={solid} verts={verts} />)}
      <OrbitControls makeDefault /><GizmoHelper alignment="bottom-right"><GizmoViewport /></GizmoHelper>
    </Canvas>
  </div>;
}
