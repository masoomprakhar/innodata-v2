import * as THREE from 'three';
import type { SensorLabel } from './sensor-labels';
import type { CameraMode, World } from './world';

export type CaptureRequest = { world: World; view: CameraMode; width: number; height: number; angle: number };

function rawMaterial(labels: SensorLabel[], near: number, far: number) {
  const columns = Math.max(1, Math.min(1024, labels.length));
  const rows = Math.max(1, Math.ceil(labels.length / columns));
  const channels = new Float32Array(columns * rows * 4);
  labels.forEach(({ id, semantic }, index) => channels.set([id, semantic, 0, 1], index * 4));
  const map = new THREE.DataTexture(channels, columns, rows, THREE.RGBAFormat, THREE.FloatType);
  map.needsUpdate = true;
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, toneMapped: false, dithering: false,
    uniforms: { labels: { value: map }, cameraNear: { value: near }, cameraFar: { value: far } },
    vertexShader: `flat out int labelIndex;
      void main() {
        vec4 p = vec4(position, 1.0);
        labelIndex = 0;
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
          labelIndex = gl_InstanceID;
        #endif
        gl_Position = projectionMatrix * (modelViewMatrix * p);
      }`,
    fragmentShader: `precision highp float;
      precision highp int;
      uniform highp sampler2D labels;
      uniform float cameraNear;
      uniform float cameraFar;
      flat in int labelIndex;
      layout(location = 0) out vec4 encodedLabel;
      layout(location = 1) out vec4 encodedDepth;
      void main() {
        int columns = textureSize(labels, 0).x;
        vec2 label = texelFetch(labels, ivec2(labelIndex % columns, labelIndex / columns), 0).rg;
        uint id = uint(label.x);
        // Undo the perspective depth transform using the rasterized depth value.
        float forwardDepth = cameraNear * cameraFar / mix(cameraFar, cameraNear, clamp(gl_FragCoord.z, 0.0, 1.0));
        uint mm = uint(round(forwardDepth * 1000.0));
        encodedLabel = vec4(float(id & 255u), float((id >> 8u) & 255u), label.y, 255.0) / 255.0;
        encodedDepth = vec4(float(mm & 255u), float((mm >> 8u) & 255u), float((mm >> 16u) & 255u), 255.0) / 255.0;
      }`,
  });
  return { material, map };
}

function readPng(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, attachment = 0) {
  const { width, height } = target;
  const pixels = new Uint8Array(width * height * 4);
  renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels, undefined, attachment);
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Canvas readback is unavailable');
  const image = context.createImageData(width, height);
  const stride = width * 4;
  for (let row = 0; row < height; row++) {
    const start = (height - row - 1) * stride;
    image.data.set(pixels.subarray(start, start + stride), row * stride);
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png').split(',')[1];
}

export function captureFrame(renderer: THREE.WebGLRenderer, scene: THREE.Scene, request: CaptureRequest) {
  const { view, width, height, angle } = request;
  const camera = new THREE.PerspectiveCamera(view === 'drone' ? 58 : 48, width / height, 1, 2500);
  const axis = angle * Math.PI / 4;
  if (view === 'satellite') {
    camera.position.set(0, 715, 0);
    camera.up.set(Math.sin(axis), 0, -Math.cos(axis));
  } else {
    const radius = view === 'orbit' ? 510 : 245;
    camera.position.set(Math.sin(axis + 0.38) * radius, view === 'orbit' ? 440 : 90, Math.cos(axis + 0.38) * radius);
  }
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  scene.updateMatrixWorld();
  const previous = renderer.getRenderTarget();
  const background = scene.background;
  const color = renderer.getClearColor(new THREE.Color());
  const alpha = renderer.getClearAlpha();
  const rgbTarget = new THREE.WebGLRenderTarget(width, height, { colorSpace: THREE.SRGBColorSpace, samples: 0 });
  const rawTarget = new THREE.WebGLRenderTarget(width, height, { colorSpace: THREE.NoColorSpace, samples: 0, count: 2 });
  const labels: { mesh: THREE.Mesh; original: THREE.Material | THREE.Material[]; pass: ReturnType<typeof rawMaterial> }[] = [];
  try {
    renderer.setRenderTarget(rgbTarget);
    renderer.render(scene, camera);
    const rgb = readPng(renderer, rgbTarget);
    scene.background = null;
    renderer.setClearColor(0, 1);
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || !object.userData.sensorLabels) return;
      const pass = rawMaterial(object.userData.sensorLabels, camera.near, camera.far);
      labels.push({ mesh: object, original: object.material, pass });
      object.material = pass.material;
    });
    renderer.setRenderTarget(rawTarget);
    renderer.render(scene, camera);
    const mask = readPng(renderer, rawTarget, 0);
    const depth = readPng(renderer, rawTarget, 1);
    const focal = height * camera.projectionMatrix.elements[5] / 2;
    return { rgb, mask, depth, camera: { width, height, view, near: camera.near, far: camera.far,
      fx: focal, fy: focal, cx: width / 2, cy: height / 2,
      camera_to_world: camera.matrixWorld.toArray(), world_to_camera: camera.matrixWorldInverse.toArray(),
      position: camera.position.toArray(), elapsed: request.world.elapsed } };
  } finally {
    for (const { mesh, original, pass } of labels) {
      mesh.material = original;
      pass.material.dispose();
      pass.map.dispose();
    }
    scene.background = background;
    renderer.setClearColor(color, alpha);
    renderer.setRenderTarget(previous);
    rgbTarget.dispose();
    rawTarget.dispose();
  }
}
