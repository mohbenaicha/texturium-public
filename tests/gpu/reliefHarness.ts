import { Camera, DataArrayTexture, DoubleSide, FloatType, Mesh, NearestFilter, PlaneGeometry, Quaternion, Scene, ShaderMaterial, Vector3, WebGLRenderer, WebGLRenderTarget } from 'three';
import viewProjectionGlsl from '../../src/projection/engine/reproject/shaders/viewProjection.glsl?raw';
import { AllocationLedger } from '../../src/projection/engine/budget/allocationLedger';
import { buildDepthMaps } from '../../src/projection/engine/reproject/buildDepthMaps';
import { LAYER_PROJECTION_GLSL } from '../../src/projection/engine/reproject/layerProjectionShader';
import { createCameraUniforms } from '../../src/projection/engine/reproject/layerUniforms';
import type { RigCameraRecord } from '../../src/projection/engine/rig/rigTypes';
import { computeLateralScale, computeLateralScaleAtDepth, computeViewRay, projectToViewImage, readViewBasis } from '../../src/projection/engine/rig/viewProjection';

// bas-relief R13 on the real GPU: a small flat patch seen by a relief view passes that view's own depth test, and the CPU
// mapping puts the map's pixels back on the patch.

const MAP_PX = 16; // coarse, so the fixed depth tolerance alone does not cover the slope
const PROBE_PX = 64;

const VERTEX = /* glsl */ `
out vec3 vWorld; out vec3 vN;
void main() { vWorld = position; vN = normal; gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0); }
`;
const FRAGMENT = /* glsl */ `
in vec3 vWorld; in vec3 vN;
${LAYER_PROJECTION_GLSL}
void main() {
  vec2 uv; float cosine; float reach; float visible;
  bool seen = layerSees(0, vWorld, normalize(vN), uv, cosine, reach, visible);
  // A background texel passes any depth test, so the point must also land on the surface in the map.
  bool onSurface = texture(uDepth, vec3(uv, 0.0)).r < 0.9999;
  gl_FragColor = vec4(seen && onSurface ? visible : 0.0, 0.0, 0.0, 1.0);
}
`;

const RECORD: RigCameraRecord = {
  id: 'core-0',
  role: 'core',
  layerIndex: 0,
  name: 'Front',
  azimuthDeg: 0,
  elevationDeg: 0,
  frustum: { left: -2, right: 2, bottom: -2, top: 2, near: 1, far: 5 },
  position: [0, 0, 3],
  target: [0, 0, 0],
  relief: { planeDistance: 1, shrinkPerUnit: 0.15 },
};

export interface ReliefDepthSummary {
  patch: string;
  mapTexels: number; // map pixels the patch covers
  offPatchMax: number; // farthest a covered map pixel, mapped back by the CPU formulas, lies off the patch's plane
  probeTexels: number;
  fullySeen: number; // probe points whose depth test passes on all four map texels
  fullySeenWithoutSlope: number; // the same with the slope term switched off
}

function countFullySeen(renderer: WebGLRenderer, material: ShaderMaterial, scene: Scene): { total: number; seen: number } {
  const target = new WebGLRenderTarget(PROBE_PX, PROBE_PX, { depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter });
  const pixels = new Uint8Array(PROBE_PX * PROBE_PX * 4);
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, new Camera());
  renderer.readRenderTargetPixels(target, 0, 0, PROBE_PX, PROBE_PX, pixels);
  renderer.setRenderTarget(null);
  target.dispose();
  let total = 0;
  let seen = 0;
  for (let i = 0; i < PROBE_PX * PROBE_PX; i += 1) {
    if (pixels[i * 4 + 3]! < 128) continue;
    total += 1;
    if (pixels[i * 4]! >= 254) seen += 1;
  }
  return { total, seen };
}

// A square patch centred at `centre`, turned so that it faces the view's ray there head on. The probe samples only its middle,
// more than a map pixel away from its edges.
function measurePatch(renderer: WebGLRenderer, patch: string, centre: Vector3): ReliefDepthSummary {
  const basis = readViewBasis(RECORD);
  const meeting = basis.position.clone().addScaledVector(basis.forward, basis.planeDistance + 1 / basis.shrinkPerUnit);
  const normal = centre.clone().sub(meeting).normalize().negate();
  if (normal.dot(basis.forward) > 0) normal.negate();
  const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), normal);
  const placed = (side: number): PlaneGeometry => new PlaneGeometry(side, side).applyQuaternion(turn).translate(centre.x, centre.y, centre.z);
  const geometry = placed(0.7);
  const middle = placed(0.3);
  const built = buildDepthMaps(renderer, geometry, [RECORD], MAP_PX, new AllocationLedger());
  if (!built.ok) throw new Error(built.error.message);
  const depths = built.value.layers[0]!;

  let mapTexels = 0;
  let offPatchMax = 0;
  for (let y = 0; y < MAP_PX; y += 1) {
    for (let x = 0; x < MAP_PX; x += 1) {
      const depth = depths[y * MAP_PX + x]!;
      if (depth >= 0.9999) continue;
      mapTexels += 1;
      const t = basis.near + depth * (basis.far - basis.near);
      const half = basis.half * computeLateralScaleAtDepth(basis, t);
      const world = basis.position
        .clone()
        .addScaledVector(basis.right, (((x + 0.5) / MAP_PX) * 2 - 1) * half)
        .addScaledVector(basis.up, (((y + 0.5) / MAP_PX) * 2 - 1) * half)
        .addScaledVector(basis.forward, t);
      offPatchMax = Math.max(offPatchMax, Math.abs(world.sub(centre).dot(normal)));
    }
  }

  const reach = new DataArrayTexture(new Uint8Array(1), 1, 1, 1);
  const uniforms = createCameraUniforms([RECORD], built.value.texture, reach, MAP_PX);
  uniforms.uUseReach!.value = 0;
  const material = new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms, side: DoubleSide });
  const mesh = new Mesh(middle, material);
  mesh.frustumCulled = false;
  const scene = new Scene();
  scene.add(mesh);
  const full = countFullySeen(renderer, material, scene);
  uniforms.uSlope!.value = 0;
  const flat = countFullySeen(renderer, material, scene);
  material.dispose();
  geometry.dispose();
  middle.dispose();
  built.value.texture.dispose();
  return { patch, mapTexels, offPatchMax, probeTexels: full.total, fullySeen: full.seen, fullySeenWithoutSlope: flat.seen };
}

// bas-relief R6: the shader mapping, evaluated at a few points, beside the TypeScript mapping at the same points.
const PROBE_POINTS = [new Vector3(0, 0, 0), new Vector3(1.2, -0.7, 0.8), new Vector3(-1.5, 1, -1.2), new Vector3(0.6, 1.4, -1.8)];
const PROBE_NORMAL = new Vector3(0.4, -0.3, 1).normalize();
const PROBE_MAP_PX = 64;

// One column per point, one row per group of four values.
const MAPPING_VERTEX = /* glsl */ `
void main() { gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }
`;
const MAPPING_FRAGMENT = /* glsl */ `
${viewProjectionGlsl}
uniform vec3 uProbe[4];
uniform vec3 uProbeNormal;
void main() {
  vec3 p = uProbe[int(gl_FragCoord.x)];
  int row = int(gl_FragCoord.y);
  float cosine = viewFacingCosine(0, p, uProbeNormal);
  if (row == 0) gl_FragColor = vec4(viewRay(0, p), cosine);
  else if (row == 1) gl_FragColor = vec4(viewImagePosition(0, p), viewDepth(0, p), viewTexelFootprint(0, p, ${PROBE_MAP_PX}.0));
  else gl_FragColor = vec4(viewWorldAt(0, viewImagePosition(0, p), viewDepth(0, p)), viewDepthSlope(0, p, uProbeNormal, cosine));
}
`;

export interface ReliefMappingSummary {
  gpu: number[][]; // per point: ray, cosine, image x and y, depth, pixel width, world x y z, depth slope
  cpu: number[][];
}

// The slope is not a function in TypeScript: take it from the surface itself, as the change of the depth at which the view's
// pixels meet the plane through the point, per world unit moved across the image.
function measureDepthSlope(basis: ReturnType<typeof readViewBasis>, point: Vector3): number {
  const image = projectToViewImage(basis, point);
  const depthWhereSeen = (x: number, y: number): number => {
    // plane(t) is linear in t, so two samples solve it
    const side = (t: number): number => {
      const half = basis.half * computeLateralScaleAtDepth(basis, t);
      const world = basis.position.clone().addScaledVector(basis.right, x * half).addScaledVector(basis.up, y * half).addScaledVector(basis.forward, t);
      return world.sub(point).dot(PROBE_NORMAL);
    };
    return side(0) / (side(0) - side(1));
  };
  const step = 1e-4;
  const alongX = (depthWhereSeen(image.x + step, image.y) - depthWhereSeen(image.x - step, image.y)) / (2 * step);
  const alongY = (depthWhereSeen(image.x, image.y + step) - depthWhereSeen(image.x, image.y - step)) / (2 * step);
  return Math.hypot(alongX, alongY) / (basis.half * computeLateralScale(basis, point));
}

function computeCpuMapping(point: Vector3): number[] {
  const basis = readViewBasis(RECORD);
  const ray = computeViewRay(basis, point);
  const image = projectToViewImage(basis, point);
  const depth = (point.clone().sub(basis.position).dot(basis.forward) - basis.near) / (basis.far - basis.near);
  const footprint = (2 * basis.half * computeLateralScale(basis, point)) / PROBE_MAP_PX;
  return [...ray.toArray(), -ray.dot(PROBE_NORMAL), image.x, image.y, depth, footprint, ...point.toArray(), measureDepthSlope(basis, point)];
}

export function reliefMappingFixture(): ReliefMappingSummary {
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  const target = new WebGLRenderTarget(PROBE_POINTS.length, 3, { depthBuffer: false, type: FloatType, minFilter: NearestFilter, magFilter: NearestFilter });
  const maps = new DataArrayTexture(new Uint8Array(1), 1, 1, 1);
  const material = new ShaderMaterial({
    vertexShader: MAPPING_VERTEX,
    fragmentShader: MAPPING_FRAGMENT,
    uniforms: { ...createCameraUniforms([RECORD], maps, maps, PROBE_MAP_PX), uProbe: { value: PROBE_POINTS }, uProbeNormal: { value: PROBE_NORMAL } },
  });
  const geometry = new PlaneGeometry(1, 1);
  try {
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    const scene = new Scene();
    scene.add(mesh);
    renderer.setRenderTarget(target);
    renderer.render(scene, new Camera());
    const pixels = new Float32Array(PROBE_POINTS.length * 3 * 4);
    renderer.readRenderTargetPixels(target, 0, 0, PROBE_POINTS.length, 3, pixels);
    const gpu = PROBE_POINTS.map((_, k) => [0, 1, 2].flatMap((row) => Array.from(pixels.subarray((row * PROBE_POINTS.length + k) * 4, (row * PROBE_POINTS.length + k) * 4 + 4))));
    return { gpu, cpu: PROBE_POINTS.map(computeCpuMapping) };
  } finally {
    geometry.dispose();
    material.dispose();
    maps.dispose();
    target.dispose();
    renderer.dispose();
  }
}

export function reliefDepthFixture(): ReliefDepthSummary[] {
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  try {
    return [measurePatch(renderer, 'on the axis', new Vector3(0, 0, 0)), measurePatch(renderer, 'on an edge ray', new Vector3(1, 0, 0))];
  } finally {
    renderer.dispose();
  }
}
