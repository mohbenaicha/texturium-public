// Engine R10 outlines: renders each tile's normals and depths and paints the found lines over the grey snapshots.
import { BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, Scene, ShaderMaterial, WebGLRenderTarget, type WebGLRenderer } from 'three';
import { keepRendererState } from '../../reproject/keepRendererState';
import type { RigCameraRecord } from '../../rig/rigTypes';
import { createViewCamera } from '../../rig/viewProjection';
import type { TilePlacement } from '../layout/layoutTypes';
import { CREASE_LINE, NO_LINE, SILHOUETTE_LINE, findOutlinePixels, type TileSurface } from './findOutlinePixels';
import { findSharpEdges } from './findSharpEdges';

const DEPTH_STEP_SHARE = 0.012; // of the model's longest side
const LINE_GREY: Record<number, number> = { [SILHOUETTE_LINE]: 0x00, [CREASE_LINE]: 0x28 };
const DEPTH_UNITS = 16_777_215; // 24 bits

// Two 8-bit passes, so no float render target is needed: the view-space normal, then the depth as a share of the camera's far plane in 24 bits.
function createSurfaceMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uFar: { value: 1 }, uDepth: { value: false } },
    vertexShader: 'varying vec3 vNormal; varying float vDepth; void main() { vNormal = normalMatrix * normal; vec4 view = modelViewMatrix * vec4(position, 1.0); vDepth = -view.z; gl_Position = projectionMatrix * view; }',
    fragmentShader: `uniform float uFar; uniform bool uDepth; varying vec3 vNormal; varying float vDepth;
      void main() {
        if (!uDepth) { gl_FragColor = vec4(normalize(vNormal) * 0.5 + 0.5, 1.0); return; }
        highp float units = floor(clamp(vDepth / uFar, 0.0, 1.0) * ${DEPTH_UNITS}.0);
        gl_FragColor = vec4(floor(units / 65536.0) / 255.0, floor(mod(units, 65536.0) / 256.0) / 255.0, mod(units, 256.0) / 255.0, 1.0);
      }`,
  });
}

// The sharp mesh edges in white over the model in black, so the surface hides the edges behind it (it is pushed back a little to keep the ones on it).
function createSharpEdgeScene(geometry: BufferGeometry): { scene: Scene; dispose(): void } {
  const surface = new MeshBasicMaterial({ color: 0x000000, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const lineGeometry = new BufferGeometry().setAttribute('position', new BufferAttribute(findSharpEdges(geometry), 3));
  const lineMaterial = new LineBasicMaterial({ color: 0xffffff });
  const mesh = new Mesh(geometry, surface);
  const lines = new LineSegments(lineGeometry, lineMaterial);
  mesh.frustumCulled = false;
  lines.frustumCulled = false;
  const scene = new Scene().add(mesh, lines);
  return {
    scene,
    dispose: () => {
      surface.dispose();
      lineGeometry.dispose();
      lineMaterial.dispose();
    },
  };
}

// WebGL reads rows from the bottom; the surface is stored from the top. A pixel the model does not cover has alpha 0.
function decodeSurface([normalBytes, depthBytes, edgeBytes]: Uint8Array[], width: number, height: number, far: number): TileSurface {
  const normals = new Float32Array(width * height * 3);
  const depths = new Float32Array(width * height);
  const sharpEdges = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const from = ((height - 1 - y) * width + x) * 4;
      if (depthBytes![from + 3] === 0) continue;
      const to = y * width + x;
      depths[to] = ((depthBytes![from]! * 65536 + depthBytes![from + 1]! * 256 + depthBytes![from + 2]!) / DEPTH_UNITS) * far;
      for (let axis = 0; axis < 3; axis += 1) normals[to * 3 + axis] = (normalBytes![from + axis]! / 255) * 2 - 1;
      sharpEdges[to] = edgeBytes![from]! > 127 ? 1 : 0;
    }
  }
  return { width, height, normals, depths, sharpEdges };
}

function paintLines(pixels: Uint8ClampedArray, canvasWidth: number, content: TilePlacement['content'], lines: Uint8Array): void {
  for (let y = 0; y < content.h; y += 1) {
    for (let x = 0; x < content.w; x += 1) {
      const line = lines[y * content.w + x]!;
      if (line === NO_LINE) continue;
      const at = ((content.y + y) * canvasWidth + content.x + x) * 4;
      pixels.fill(LINE_GREY[line]!, at, at + 3); // the alpha stays: the view marks read it
    }
  }
}

export interface OutlineSnapshots {
  geometry: BufferGeometry;
  cameras: RigCameraRecord[];
  placements: TilePlacement[];
  pixels: Uint8ClampedArray; // the top-down canvas, drawn into in place
  canvasWidth: number;
  canvasHeight: number;
  longestSide: number;
}

export function drawOutlines(renderer: WebGLRenderer, { geometry, cameras, placements, pixels, canvasWidth, canvasHeight, longestSide }: OutlineSnapshots): void {
  const material = createSurfaceMaterial();
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new Scene();
  scene.add(mesh);
  const sharpEdges = createSharpEdgeScene(geometry);
  // Canvas-sized, with each tile at the grey pass's own viewport, so both passes cover exactly the same pixels.
  const target = new WebGLRenderTarget(canvasWidth, canvasHeight, { depthBuffer: true, generateMipmaps: false });
  try {
    keepRendererState(renderer, () => {
      renderer.autoClear = false;
      renderer.setClearColor(0x000000, 0);
      target.scissorTest = true;
      for (const placement of placements) {
        const record = cameras[placement.cameraIndex]!;
        const { x, y, w, h } = placement.content;
        const camera = createViewCamera(record, placement.window);
        target.viewport.set(x, canvasHeight - y - h, w, h);
        target.scissor.copy(target.viewport);
        material.uniforms['uFar']!.value = record.frustum.far;
        const renderTile = (drawn: Scene) => {
          const bytes = new Uint8Array(w * h * 4);
          renderer.setRenderTarget(target); // three reads the target's viewport and scissor only when the target is set
          renderer.clear();
          renderer.render(drawn, camera);
          renderer.readRenderTargetPixels(target, x, canvasHeight - y - h, w, h, bytes);
          return bytes;
        };
        const passes = [false, true].map((isDepth) => {
          material.uniforms['uDepth']!.value = isDepth;
          return renderTile(scene);
        });
        const surface = decodeSurface([...passes, renderTile(sharpEdges.scene)], w, h, record.frustum.far);
        paintLines(pixels, canvasWidth, placement.content, findOutlinePixels(surface, longestSide * DEPTH_STEP_SHARE));
      }
    });
  } finally {
    target.dispose();
    material.dispose();
    sharpEdges.dispose();
  }
}
