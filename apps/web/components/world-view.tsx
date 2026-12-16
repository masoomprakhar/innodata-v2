'use client';

import { Component, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { useStudio } from '@/lib/studio';
import { semantic, type SensorLabel } from '@/lib/sensor-labels';
import { elevationAt, type Flood, type Layout, type Terrain, type World } from '@/lib/world';

type Vec = [number, number, number];
type Instance = { position: Vec; scale: Vec; color: string; yaw?: number; tilt?: number; sensor: SensorLabel };

function Instances({ data, geometry, pick, flat = false, cast = true }: {
  data: Instance[]; geometry: THREE.BufferGeometry; pick?: (event: ThreeEvent<MouseEvent>) => void; flat?: boolean; cast?: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const transform = new THREE.Object3D();
    const color = new THREE.Color();
    data.forEach((value, index) => {
      transform.position.set(...value.position);
      transform.scale.set(...value.scale);
      transform.rotation.set(value.tilt ?? 0, value.yaw ?? 0, 0, 'YXZ');
      transform.updateMatrix();
      mesh.setMatrixAt(index, transform.matrix);
      mesh.setColorAt(index, color.set(value.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.computeBoundingBox();
    mesh.userData.sensorLabels = data.map((value) => value.sensor);
  }, [data]);
  return data.length ? <instancedMesh ref={ref} args={[geometry, undefined, data.length]} castShadow={cast} receiveShadow onClick={pick}>
    <meshStandardMaterial roughness={0.89} flatShading={flat} />
  </instancedMesh> : null;
}

const cube = new THREE.BoxGeometry(1, 1, 1);
const trunk = new THREE.CylinderGeometry(0.18, 0.25, 1, 6);
const leaf = new THREE.IcosahedronGeometry(0.5, 1);
const conifer = new THREE.ConeGeometry(0.55, 1, 7);
const roof = (() => {
  const model = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-0.5, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 1)]),
    { bevelEnabled: false, depth: 1 });
  model.translate(0, 0, -0.5);
  return model;
})();

function TerrainMesh({ terrain }: { terrain: Terrain }) {
  const geometry = useMemo(() => {
    const { rows, columns, cell, origin } = terrain;
    const mesh = new THREE.PlaneGeometry(columns * cell, rows * cell, columns, rows);
    mesh.rotateX(-Math.PI / 2);
    mesh.translate(origin[0] + columns * cell / 2, 0, origin[1] + rows * cell / 2);
    const xyz = mesh.getAttribute('position');
    const colors: number[] = [];
    const moss = new THREE.Color('#799556'), grass = new THREE.Color('#486943');
    const dirt = new THREE.Color('#827557'), silt = new THREE.Color('#5c7969');
    const color = new THREE.Color();
    for (let i = 0; i < xyz.count; i++) {
      const x = xyz.getX(i), z = xyz.getZ(i);
      const h = elevationAt(terrain, x, z);
      xyz.setY(i, h);
      const noise = 0.5 + Math.sin(x * 0.075 + z * 0.038) * Math.cos(z * 0.083) * 0.24 + Math.sin(i * 33.989) * 0.085;
      color.copy(grass).lerp(moss, Math.max(0, Math.min(1, noise + h * 0.012)));
      if (h < 3) color.lerp(dirt, (3 - Math.max(0, h)) * 0.22);
      if (h < 0) color.lerp(silt, 0.7);
      colors.push(color.r, color.g, color.b);
    }
    mesh.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    mesh.computeVertexNormals();
    return mesh;
  }, [terrain]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const { columns, rows, cell } = terrain;
  return <>
    <mesh geometry={geometry} receiveShadow userData={{ sensorLabels: [{ id: 40001, semantic: semantic.terrain }] }}><meshStandardMaterial vertexColors roughness={1} /></mesh>
    <mesh position={[0, -7.1, 0]} receiveShadow userData={{ sensorLabels: [{ id: 40001, semantic: semantic.terrain }] }}>
      <boxGeometry args={[columns * cell, 8, rows * cell]} />
      <meshStandardMaterial color="#313b30" roughness={1} />
    </mesh>
  </>;
}

function WaterMesh({ terrain, flood, fixedTime }: { terrain: Terrain; flood: Flood; fixedTime?: number }) {
  const material = useRef<THREE.ShaderMaterial>(null);
  useFrame(({ clock }) => { if (material.current && fixedTime === undefined) material.current.uniforms.time.value = clock.elapsedTime; });
  const geometry = useMemo(() => {
    const vertices: number[] = [];
    const depths: number[] = [];
    const { origin, cell, columns } = terrain;
    flood.depths.forEach((depth, index) => {
      if (depth <= 0) return;
      const x = origin[0] + index % columns * cell, z = origin[1] + Math.floor(index / columns) * cell;
      const y = flood.surface + 0.015;
      vertices.push(x, y, z, x, y, z + cell, x + cell, y, z, x + cell, y, z, x, y, z + cell, x + cell, y, z + cell);
      depths.push(depth, depth, depth, depth, depth, depth);
    });
    const buffer = new THREE.BufferGeometry();
    buffer.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    buffer.setAttribute('waterDepth', new THREE.Float32BufferAttribute(depths, 1));
    return buffer;
  }, [terrain, flood]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const capture = fixedTime !== undefined;
  const uniforms = useMemo(() => ({ time: { value: fixedTime ?? 0 }, opaque: { value: capture ? 1 : 0 } }), [capture, fixedTime]);
  return <mesh geometry={geometry} renderOrder={2} userData={{ sensorLabels: [{ id: 40002, semantic: semantic.water }] }}>
    <shaderMaterial ref={material} uniforms={uniforms} transparent={!capture} depthWrite={capture}
      vertexShader={`attribute float waterDepth; varying vec2 p; varying float depth;
        void main() { p = position.xz; depth = waterDepth; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`}
      fragmentShader={`uniform float time; uniform float opaque; varying vec2 p; varying float depth;
        void main() {
          float wave = sin(p.x*.69+p.y*.4+sin(p.y*.22)*1.7+time*1.6)*.5+.5;
          float sweep = sin(p.y*.82-p.x*.22-time*1.25)*.5+.5;
          float gleam = pow(wave*sweep, 6.0)*.09;
          vec3 tinted = mix(vec3(.115,.44,.43),vec3(.017,.18,.25),smoothstep(0.0,6.5,depth));
          gl_FragColor=vec4(tinted+gleam+wave*.023, mix(mix(.45,.94,smoothstep(0.0,2.3,depth)),1.0,opaque));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`} />
  </mesh>;
}

function Landscape({ layout, flood }: { layout: Layout; flood: Flood }) {
  const { terrain } = layout;
  const landscape = useMemo(() => {
    const foliage = ['#385d38', '#527447', '#6b8648', '#426044', '#758e44'];
    const crops = [['#697d3d', '#89944d'], ['#7e713b', '#a39760'], ['#436d42', '#679457'], ['#615b3b', '#898053'], ['#6c753a', '#9b9c59']];
    const branches: Instance[] = [], crowns: Instance[] = [], pines: Instance[] = [], strips: Instance[] = [];
    for (const [index, tree] of layout.trees.entries()) {
      const { x, z, base, size, style } = tree;
      const sensor = { id: 20000 + index, semantic: semantic.tree };
      branches.push({ position: [x, base + size * 0.28, z], scale: [size * 0.44, size * 0.61, size * 0.44], color: '#615642', sensor });
      const top = { position: [x, base + size * 0.79, z] as Vec, scale: [size * 0.91, size * 0.93, size * 0.97] as Vec, yaw: x, color: foliage[style], sensor };
      if (style === 3) {
        pines.push({ ...top, scale: [size * 0.64, size * 1.31, size * 0.64] });
      } else {
        crowns.push(top, { ...top, position: [x + size * 0.23, base + size * 0.64, z + size * 0.17], scale: [size * 0.59, size * 0.62, size * 0.61] });
      }
    }
    for (const [index, plot] of layout.plots.entries()) {
      const [x0, z0, x1, z1] = plot.bounds;
      const sensor = { id: 30000 + index, semantic: semantic.crop };
      for (let x = x0 + 1.2, i = 0; x < x1; x += 2.45, i++) {
        for (let start = z0; start < z1; start += 7) {
          const end = Math.min(start + 7, z1), z = (start + end) / 2;
          const a = elevationAt(terrain, x, start), b = elevationAt(terrain, x, end);
          strips.push({ position: [x, elevationAt(terrain, x, z) + 0.24, z],
            scale: [i % 2 ? 1.15 : 1.58, 0.31, end - start + 0.12], tilt: -Math.atan2(b - a, end - start), color: crops[plot.style][i % 2], sensor });
        }
      }
    }
    return { branches, crowns, pines, strips };
  }, [layout, terrain]);
  const roads = useMemo(() => {
    const surfaces: Instance[] = [], details: Instance[] = [];
    const inundated = new Set(flood.inundated);
    for (const [index, road] of layout.roads.entries()) {
      const [[ax, az], [bx, bz]] = road.points;
      const length = Math.hypot(bx - ax, bz - az);
      const yaw = Math.atan2(bx - ax, bz - az);
      const n = Math.ceil(length / 6);
      const width = road.bridge ? 7.6 : 5.3;
      const sensor = { id: 10000 + index, semantic: road.bridge ? semantic.bridge : semantic.road };
      const base = (progress: number) => {
        const x = THREE.MathUtils.lerp(ax, bx, progress), z = THREE.MathUtils.lerp(az, bz, progress);
        const ground = elevationAt(terrain, x, z) + 0.38;
        const deck = THREE.MathUtils.lerp(...road.deck, progress);
        return road.bridge ? deck : THREE.MathUtils.lerp(ground, deck, Math.max(0, 1 - Math.min(progress, 1 - progress) * length / 12));
      };
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const x = THREE.MathUtils.lerp(ax, bx, t), z = THREE.MathUtils.lerp(az, bz, t);
        const y = base(t), tilt = -Math.atan2(base((i + 1) / n) - base(i / n), length / n);
        surfaces.push({ position: [x, y, z], scale: [width, 0.34, length / n + 0.13], yaw, tilt,
          color: road.bridge ? '#8d8e79' : inundated.has(road.id) ? '#80705d' : '#707169', sensor });
        if (i % 2 === 0) details.push({ position: [x, y + 0.2, z], scale: [0.16, 0.04, 2.1], yaw, tilt, color: '#b3ad85', sensor });
        if (road.bridge) {
          for (const side of [-1, 1]) details.push({ position: [x + Math.cos(yaw) * side * 3.8, y + 0.65, z - Math.sin(yaw) * side * 3.8],
            scale: [0.23, 0.43, length / n + 0.1], yaw, tilt, color: '#b1b7a2', sensor });
          if (i % 5 === 0) {
            const ground = elevationAt(terrain, x, z);
            if (y > ground + 1) details.push({ position: [x, (y + ground) / 2, z], scale: [3.1, y - ground, 2.2], color: '#777c6a', sensor });
          }
        }
      }
    }
    return { surfaces, details };
  }, [layout, terrain, flood.inundated]);
  return <>
    <Instances data={landscape.strips} geometry={cube} cast={false} />
    <Instances data={landscape.branches} geometry={trunk} />
    <Instances data={landscape.crowns} geometry={leaf} flat />
    <Instances data={landscape.pines} geometry={conifer} flat />
    <Instances data={roads.surfaces} geometry={cube} cast={false} />
    <Instances data={roads.details} geometry={cube} />
  </>;
}

function Buildings({ layout, flood, capture = false }: { layout: Layout; flood: Flood; capture?: boolean }) {
  const selected = useStudio((s) => s.selection);
  const labels = useStudio((s) => s.labels);
  const data = useMemo(() => {
    const walls = ['#bcac8b', '#c7b397', '#a79071', '#bcb7a3', '#a8a399', '#c8b284', '#bba18a'];
    const tile = ['#a66247', '#8f503d', '#8e6c52', '#646d6c', '#9b694e', '#75817a', '#a26b57'];
    const bodies = [], roofs = [], flatRoofs = [], accents = [], windows = [];
    for (const [index, b] of layout.buildings.entries()) {
      const sensor = { id: index + 1, semantic: semantic[b.kind] };
      const civic = b.kind === 'hospital' || b.kind === 'shelter';
      const flat = civic || b.kind === 'apartment';
      const color = civic ? '#d5cbb2' : walls[b.style];
      bodies.push({ position: [b.x, b.base + b.height / 2 - 0.1, b.z] as Vec, scale: [b.width, b.height + 0.3, b.length] as Vec, yaw: b.yaw, color, sensor });
      const roofData = { position: [b.x, b.base + b.height, b.z] as Vec,
        scale: [b.width * 1.08, flat ? 0.51 : b.width * 0.26, b.length * 1.08] as Vec, yaw: b.yaw,
        color: civic ? (b.kind === 'shelter' ? '#61a594' : '#a77c65') : tile[b.style], sensor };
      if (flat) flatRoofs.push(roofData);
      else roofs.push(roofData);
      const rotate = (x: number, z: number, y: number): Vec => [b.x + x * Math.cos(b.yaw) + z * Math.sin(b.yaw), y, b.z - x * Math.sin(b.yaw) + z * Math.cos(b.yaw)];
      for (let floor = 0; floor < Math.max(1, Math.floor(b.height / 3.8)); floor++) {
        for (const side of [-1, 1]) for (const offset of [-0.29, 0, 0.29]) {
          windows.push({ position: rotate(offset * b.width, side * (b.length / 2 + 0.03), b.base + 1.95 + floor * 3.75),
            scale: [0.85, 0.97, 0.12] as Vec, yaw: b.yaw, color: '#465757', sensor });
        }
      }
      if (civic && (labels || capture)) {
        const key = b.kind === 'shelter' ? '#a7f4d4' : '#f1b1a5';
        const y = b.base + b.height + 0.34;
        accents.push({ position: [b.x, y, b.z] as Vec, scale: [4.5, 0.14, 1.15] as Vec, color: key, sensor },
          { position: [b.x, y, b.z] as Vec, scale: [1.15, 0.15, 4.5] as Vec, color: key, sensor });
      }
    }
    return { bodies, roofs, flatRoofs, accents, windows };
  }, [layout, labels, capture]);
  const active = capture ? undefined : layout.buildings.find((b) => b.id === selected);
  function pick(event: ThreeEvent<MouseEvent>) {
    if (event.instanceId === undefined) return;
    event.stopPropagation();
    useStudio.getState().set({ selection: layout.buildings[event.instanceId]?.id ?? null });
  }
  return <>
    <Instances data={data.bodies} geometry={cube} pick={pick} />
    <Instances data={data.roofs} geometry={roof} />
    <Instances data={data.flatRoofs} geometry={cube} />
    <Instances data={data.windows} geometry={cube} cast={false} />
    <Instances data={data.accents} geometry={cube} cast={false} />
    {active && <mesh position={[active.x, active.base + active.height / 2 + 0.6, active.z]} rotation={[0, active.yaw, 0]}>
      <boxGeometry args={[active.width + 1, active.height + 2.8, active.length + 1]} />
      <meshBasicMaterial color={flood.affected[active.id] ? '#f2ad62' : '#6bf5d0'} wireframe />
    </mesh>}
  </>;
}

function Camera({ locked }: { locked: boolean }) {
  const { camera, invalidate, size } = useThree();
  const { mode, altitude, resetView } = useStudio();
  const controls = useRef<React.ComponentRef<typeof OrbitControls>>(null);
  useLayoutEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    const aspect = size.width / Math.max(1, size.height);
    const fov = locked ? THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(360 / (597 * aspect))), 48, 100) : 43;
    camera.setFocalLength(camera.getFilmHeight() / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2)));
  }, [camera, locked, size.width, size.height]);
  useLayoutEffect(() => {
    const target = mode === 'drone' ? new THREE.Vector3(-18, 6, -24) : new THREE.Vector3(2, 2, 7);
    if (mode === 'satellite') camera.position.set(2, altitude, 7.1);
    else if (mode === 'drone') camera.position.set(-98, altitude, 140);
    else camera.position.set(-285, altitude, 435);
    if (controls.current) { controls.current.target.copy(target); controls.current.update(); }
    else camera.lookAt(target);
    invalidate();
  }, [camera, mode, altitude, resetView, invalidate]);
  return <OrbitControls ref={controls} enabled={!locked} enableDamping dampingFactor={0.12}
    enableRotate={mode !== 'satellite'} minDistance={28} maxDistance={1250} maxPolarAngle={Math.PI * 0.485} />;
}

function RenderReady() {
  useFrame(({ gl }) => {
    if (!gl.domElement.dataset.rendered) gl.domElement.dataset.rendered = 'true';
  });
  return null;
}

class ViewBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <div className="viewport-message">3D rendering requires WebGL 2. The simulation and telemetry remain available.</div> : this.props.children; }
}

export function WorldScene({ world, baseline = false, capture = false }: { world: World; baseline?: boolean; capture?: boolean }) {
  const { fog, hour } = world.config.parameters;
  const daylight = Math.max(0.15, Math.sin((hour - 6) * Math.PI / 12));
  const flood = baseline ? world.baseline : world.flood;
  return <>
    <color attach="background" args={[daylight > 0.25 ? '#1b302d' : '#131f2b']} />
    <fog attach="fog" args={['#334a43', 390 + (1 - fog) * 270, 1320 - fog * 510]} />
    <hemisphereLight args={['#e1eddd', '#4d4937', 0.56 + daylight * 1.4]} />
    <directionalLight position={[-235, 225, -180]} color={daylight > 0.3 ? '#ffe1b4' : '#9ab5ea'} intensity={0.5 + daylight * 2.35}
      castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-380} shadow-camera-right={380}
      shadow-camera-top={360} shadow-camera-bottom={-360} shadow-camera-far={1000} shadow-normalBias={0.75} />
    <TerrainMesh terrain={world.layout.terrain} />
    <Landscape layout={world.layout} flood={flood} />
    <Buildings layout={world.layout} flood={flood} capture={capture} />
    <WaterMesh terrain={world.layout.terrain} flood={flood} fixedTime={capture ? world.elapsed : undefined} />
  </>;
}

export default function WorldView({ world, baseline = false, locked = false }: { world: World; baseline?: boolean; locked?: boolean }) {
  return <ViewBoundary><Canvas aria-label={baseline ? 'Baseline terrain' : 'Interactive 3D terrain'}
    camera={{ fov: 43, near: 1, far: 2500 }} shadows="percentage" dpr={[1, 1.55]}
    gl={{ antialias: true, powerPreference: 'high-performance' }} onPointerMissed={() => useStudio.getState().set({ selection: null })}>
    <Camera locked={locked} />
    <RenderReady />
    <WorldScene world={world} baseline={baseline} />
  </Canvas></ViewBoundary>;
}
