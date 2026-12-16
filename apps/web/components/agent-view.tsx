'use client';

import { Line, OrbitControls } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import { Vector3 } from 'three';
import type { Point3, Pose } from '@/lib/agents';
import type { World } from '@/lib/world';
import { WorldScene } from './world-view';

function ViewRig({ pose, follow }: { pose: Pose; follow: boolean }) {
  const controls = useRef<React.ComponentRef<typeof OrbitControls>>(null);
  const offset = new Vector3();
  const focus = new Vector3();
  useFrame(({ camera }, delta) => {
    if (!controls.current || !follow) return;
    focus.set(...pose.position);
    offset.set(-Math.sin(pose.yaw) * 98, 67, Math.cos(pose.yaw) * 98).add(focus);
    const amount = 1 - Math.exp(-Math.min(delta, .1) * 8);
    camera.position.lerp(offset, amount);
    controls.current.target.lerp(focus, amount);
    controls.current.update();
  });
  return <OrbitControls ref={controls} enableDamping enabled={!follow} minDistance={45} maxDistance={900} target={follow ? undefined : pose.position} />;
}

export default function AgentView({ world, pose, path, follow }: { world: World; pose: Pose; path: Point3[]; follow: boolean }) {
  const [x, y, z] = pose.position;
  return <Canvas aria-label="Third-person drone simulation" camera={{ position: [x - 96, y + 70, z + 108], fov: 57 }} dpr={[1, 1.4]}>
    <WorldScene world={world} capture />
    <ViewRig pose={pose} follow={follow} />
    {path.length > 1 && <Line points={path} color="#7ff0d8" lineWidth={2.4} />}
    <group position={pose.position} rotation={[0, -pose.yaw, 0]}>
      <mesh><boxGeometry args={[6, 1.7, 8]} /><meshStandardMaterial color="#73e2cb" emissive="#1a5449" /></mesh>
      {[-1, 1].flatMap((side) => [-1, 1].map((end) => <mesh key={`${side}-${end}`} position={[side * 4, .3, end * 3]}>
        <cylinderGeometry args={[2, 2, .4, 14]} /><meshStandardMaterial color="#163e38" />
      </mesh>))}
    </group>
  </Canvas>;
}
