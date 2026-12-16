'use client';

import { Canvas, useThree } from '@react-three/fiber';
import { useEffect, useState } from 'react';
import { WorldScene } from '@/components/world-view';
import { captureFrame, type CaptureRequest } from '@/lib/capture-frame';

type Pending = {
  request: CaptureRequest;
  resolve: (result: ReturnType<typeof captureFrame>) => void;
  reject: (reason: unknown) => void;
};

declare global {
  interface Window { terraforgeCapture?: (request: CaptureRequest) => Promise<ReturnType<typeof captureFrame>> }
}

function CaptureSession() {
  const [work, setWork] = useState<Pending | null>(null);
  const { gl, scene } = useThree();
  useEffect(() => {
    window.terraforgeCapture = (request) => new Promise((resolve, reject) => setWork({ request, resolve, reject }));
    return () => { delete window.terraforgeCapture; };
  }, []);
  useEffect(() => {
    if (!work) return;
    const frame = requestAnimationFrame(() => {
      try { work.resolve(captureFrame(gl, scene, work.request)); }
      catch (error) { work.reject(error); }
    });
    return () => cancelAnimationFrame(frame);
  }, [work, gl, scene]);
  return work ? <WorldScene world={work.request.world} capture /> : null;
}

export default function CapturePage() {
  return <div style={{ width: 640, height: 480 }}><Canvas frameloop="never" dpr={1} gl={{ antialias: false, alpha: false }}>
    <CaptureSession />
  </Canvas></div>;
}
