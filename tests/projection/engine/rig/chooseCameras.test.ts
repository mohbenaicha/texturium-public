import { BufferAttribute, BufferGeometry, Vector3, type WebGLRenderer } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { LoadedModel } from '../../../../src/projection/engine/model/modelTypes';
import { buildCandidates } from '../../../../src/projection/engine/rig/buildCandidates';
import { migrateSavedSetRecord } from '../../../../src/projects/records/savedSetRecord';
import { roundTripped } from '../../../projects/projectFixtures';
import { sampleNewSet } from '../../../projects/store/storeFixtures';
import { chooseCameras } from '../../../../src/projection/engine/rig/chooseCameras';
import { DEFAULT_SELECTION_OPTIONS, type SelectionOptions, type UserViewRecord } from '../../../../src/projection/engine/rig/rigTypes';
import { createFakeRenderer } from '../../../support/fakeRenderer';

// The code flag, made writable so that one test can turn it on; it starts as shipped.
const flag = vi.hoisted(() => ({ enabled: false, depthMultiple: 2 }));
vi.mock('../../../../src/projection/engine/rig/reliefViews', async (original) => ({
  ...(await original<typeof import('../../../../src/projection/engine/rig/reliefViews')>()),
  RELIEF_VIEWS: flag,
}));

// One triangle facing +Z, with UVs.
function triangleModel(): LoadedModel {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0, 0.5, 0]), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1]), 2));
  return {
    geometry,
    meshRecord: { id: 'm', name: 'm', vertexCount: 3, triangleCount: 1, uvSource: 'file' as LoadedModel['meshRecord']['uvSource'] },
    bounds: { center: new Vector3(), radius: 1 },
  };
}

// Every id render shows face 0 (id 1) over the whole square.
const seeingFaceZero = (): WebGLRenderer =>
  createFakeRenderer({
    fillPixels: (buffer) => {
      const bytes = new Uint8Array(buffer.buffer);
      for (let i = 0; i < bytes.length; i += 4) bytes.set([1, 0, 0, 255], i);
    },
  }).renderer;

const camerasFor = (options: Partial<SelectionOptions>) => {
  const result = chooseCameras(seeingFaceZero(), triangleModel(), { ...DEFAULT_SELECTION_OPTIONS, closeUps: 0, ...options });
  if (!result.ok) throw new Error(result.error.message);
  return result.value.cameras;
};

describe('chooseCameras', () => {
  it('R45 refuses a model without UVs before any rendering', () => {
    const model: LoadedModel = {
      geometry: new BufferGeometry(),
      meshRecord: { id: 'm', name: 'm', vertexCount: 0, triangleCount: 0, uvSource: 'none' },
      bounds: { center: new Vector3(), radius: 1 },
    };
    const neverUsed = null as unknown as WebGLRenderer;
    const result = chooseCameras(neverUsed, model, DEFAULT_SELECTION_OPTIONS);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('no-uvs');
  });

  const userView = (patch: Partial<UserViewRecord> = {}): UserViewRecord => ({ azimuthDeg: 0, elevationDeg: 0, halfInRadii: 0.3, rightInRadii: 0, upInRadii: 0, ...patch });
  const twoViews = [userView(), userView({ azimuthDeg: 30 })];
  const seeingNothing = (): WebGLRenderer => createFakeRenderer().renderer;

  const selectionFor = (options: Partial<SelectionOptions>) => {
    const result = chooseCameras(seeingFaceZero(), triangleModel(), { ...DEFAULT_SELECTION_OPTIONS, ...options });
    if (!result.ok) throw new Error(result.error.message);
    return result.value;
  };
  const NO_AUX = { stopRule: 'count', count: 0, maxAux: 0 } as const;

  it('custom-cameras R26 with no auxiliary views asked for, only the six core slots are measured', () => {
    for (const patch of [{}, { coreViews: twoViews }]) {
      const chosen = selectionFor({ ...NO_AUX, ...patch });
      expect(chosen.selection.candidateCount).toBe(6);
      expect(chosen.cameras).toHaveLength(6);
      expect(chosen.selection.auxCameraIds).toEqual([]);
    }
  }, 60_000);

  it('custom-cameras R26 the core cameras are the same as when auxiliary views are asked for', () => {
    for (const patch of [{}, { coreViews: twoViews }]) {
      const withAux = selectionFor({ maxAux: 20, minAux: 10, closeUps: 2, ...patch });
      expect(selectionFor({ ...NO_AUX, ...patch }).cameras).toEqual(withAux.cameras.slice(0, 6));
    }
  }, 120_000);

  it('custom-cameras R8 user views fill the core slots in order, the rest are Unused, and the options keep them', () => {
    const result = chooseCameras(seeingFaceZero(), triangleModel(), { ...DEFAULT_SELECTION_OPTIONS, closeUps: 0, coreViews: twoViews });
    if (!result.ok) throw new Error(result.error.message);
    const cores = result.value.cameras.slice(0, 6);
    expect(cores.map((camera) => camera.name)).toEqual(['Camera 1', 'Camera 2', 'Unused', 'Unused', 'Unused', 'Unused']);
    expect(cores.map((camera) => camera.layerIndex)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(cores.map((camera) => camera.id)).toEqual(['core-0', 'core-1', 'core-2', 'core-3', 'core-4', 'core-5']);
    expect(cores.every((camera) => camera.up?.length === 3)).toBe(true);
    expect(cores[1]!.azimuthDeg).toBe(30);
    expect(result.value.selection.options.coreViews).toEqual(twoViews);
  }, 60_000);

  it('custom-cameras R8 an enabled core with no user view is cut from the baseline, in both selection paths', () => {
    for (const closeUps of [0, 2]) {
      const result = chooseCameras(seeingFaceZero(), triangleModel(), { ...DEFAULT_SELECTION_OPTIONS, closeUps, coreViews: [userView()], enabledCores: [3] });
      if (!result.ok) throw new Error(result.error.message);
      expect(result.value.selection.baseCoveragePct, String(closeUps)).toBe(0);
    }
  }, 60_000);

  it('custom-cameras R10 a user camera never shows more than the framed square, in both selection paths', () => {
    for (const closeUps of [0, 2]) {
      const result = chooseCameras(seeingFaceZero(), triangleModel(), { ...DEFAULT_SELECTION_OPTIONS, closeUps, coreViews: [userView()] });
      if (!result.ok) throw new Error(result.error.message);
      const front = result.value.cameras[0]!;
      expect(front.frustum.right, String(closeUps)).toBeCloseTo(0.3, 9);
      expect(new Vector3(...front.target).length(), String(closeUps)).toBeCloseTo(0, 9);
    }
  }, 60_000);

  it('custom-cameras R11 an enabled user view that sees nothing fails with view-empty and names the camera, in both selection paths', () => {
    for (const closeUps of [0, 2]) {
      const result = chooseCameras(seeingNothing(), triangleModel(), { ...DEFAULT_SELECTION_OPTIONS, closeUps, coreViews: twoViews, enabledCores: [1] });
      expect(result.ok, String(closeUps)).toBe(false);
      if (result.ok) continue;
      expect(result.error.code).toBe('view-empty');
      expect(result.error.message).toContain('Camera 2');
    }
  }, 60_000);

  it('custom-cameras R11 a user view that is not enabled may see nothing, and the canonical views are never refused', () => {
    expect(chooseCameras(seeingNothing(), triangleModel(), { ...DEFAULT_SELECTION_OPTIONS, closeUps: 0, coreViews: twoViews, enabledCores: [] }).ok).toBe(true);
    expect(chooseCameras(seeingNothing(), triangleModel(), { ...DEFAULT_SELECTION_OPTIONS, closeUps: 0 }).ok).toBe(true);
  }, 60_000);

  it('custom-cameras R8 refuses no views or seven views before rendering', () => {
    for (const coreViews of [[], Array.from({ length: 7 }, () => userView())]) {
      const { renderer, renderCalls } = createFakeRenderer();
      const result = chooseCameras(renderer, triangleModel(), { ...DEFAULT_SELECTION_OPTIONS, coreViews });
      expect(!result.ok && result.error.code, String(coreViews.length)).toBe('internal');
      expect(renderCalls()).toBe(0);
    }
  });

  it('custom-cameras R9 a user record carries the orbit up of its direction', () => {
    const [front] = camerasFor({ coreViews: [userView({ azimuthDeg: 30, elevationDeg: 20 })] });
    const [azimuth, elevation] = [Math.PI / 6, Math.PI / 9];
    const orbitUp = [-Math.sin(elevation) * Math.sin(azimuth), Math.cos(elevation), -Math.sin(elevation) * Math.cos(azimuth)];
    orbitUp.forEach((component, axis) => expect(front!.up![axis]).toBeCloseTo(component, 9));
  }, 60_000);

  it('custom-cameras R8 a set of one user camera passes the set reader', () => {
    const whole = { x: 0, y: 0, w: 1, h: 1 };
    const captured = camerasFor({ coreViews: [userView({ elevationDeg: 40 })] }).map((camera) => ({ ...camera, trimRect: whole, cropRect: whole, imageIndex: 0 })); // what the capture adds
    const cameras = roundTripped(captured) as typeof captured;
    const raw = { schemaVersion: 4, projectId: 'p1', ...(roundTripped(sampleNewSet('set-1')) as Record<string, unknown>), cameras, atlases: [{ canvas: { width: 2048, height: 2048 }, kind: 'core', cameraIds: cameras.map((camera) => camera.id), squarePx: cameras.map(() => 820), layout: 'trimmed', shrinkShare: 0.25, droppedAuxIds: [] }] };
    const read = migrateSavedSetRecord(raw);
    expect(read.ok ? read.value.cameras : read.error.message).toEqual(cameras);
  }, 60_000);

  it('custom-cameras R13 without user views every record is the canonical view fitted to the silhouette, as before', () => {
    // Face 0 fills every id render, so the fit is the candidate's own square with the margin around it.
    const expected = buildCandidates(triangleModel().bounds, false).slice(0, 6).map((view, i) => {
      const half = view.half * 1.04;
      const frustum = { left: -half, right: half, bottom: -half, top: half, near: view.near, far: view.far };
      return { id: `core-${i}`, role: view.role, layerIndex: i, name: view.name, azimuthDeg: view.azimuthDeg, elevationDeg: view.elevationDeg, frustum, position: view.position.toArray(), target: view.target.toArray() };
    });
    expect(roundTripped(camerasFor({}).slice(0, 6))).toEqual(roundTripped(expected));
  }, 60_000);

  it('bas-relief R1 without the option no record carries relief', () => {
    const cameras = camerasFor({});
    expect(cameras.length).toBeGreaterThanOrEqual(6);
    expect(cameras.some((camera) => 'relief' in camera)).toBe(false);
  }, 60_000);

  it('bas-relief R1 with the flag on and no option, the constant decides, with its depth multiple', () => {
    Object.assign(flag, { enabled: true, depthMultiple: 3 });
    try {
      const cameras = camerasFor({});
      // The front view looks at a flat triangle, so the radius floors the convergence length: 1 / (3 * 1.04 * 1).
      expect(cameras[0]!.relief!.shrinkPerUnit).toBeCloseTo(1 / (3 * 1.04), 9);
      expect(cameras.every((camera) => camera.relief)).toBe(true);
    } finally {
      Object.assign(flag, { enabled: false, depthMultiple: 2 });
    }
  }, 60_000);

  it('bas-relief R1 refuses an unusable depth multiple with an internal failure before rendering', () => {
    const { renderer, renderCalls } = createFakeRenderer();
    const result = chooseCameras(renderer, triangleModel(), { ...DEFAULT_SELECTION_OPTIONS, relief: { depthMultiple: 1 } });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('internal');
    expect(renderCalls()).toBe(0);
  }, 60_000);

  it('bas-relief R2 with the option every camera carries relief on an unmoved axis', () => {
    const cameras = camerasFor({ relief: { depthMultiple: 2 } });
    for (const camera of cameras) {
      expect(camera.relief!.shrinkPerUnit, camera.id).toBeGreaterThan(0);
      expect(camera.relief!.planeDistance, camera.id).toBe(camera.frustum.near);
      expect(new Vector3(...camera.target).length(), camera.id).toBeCloseTo(0, 12);
    }
  }, 60_000);

  it('bas-relief R2 close-up views carry the relief of their whole view and keep the close-up size', () => {
    const cameras = camerasFor({ closeUps: 4, enabledCores: [], relief: { depthMultiple: 2 } });
    const closeUps = cameras.slice(6);
    expect(closeUps.length).toBeGreaterThan(0);
    for (const camera of closeUps) {
      expect(camera.relief!.planeDistance, camera.id).toBe(camera.frustum.near);
      expect(camera.frustum.right, camera.id).toBeCloseTo(0.25 * 1.02, 12);
    }
  }, 60_000); // 134 id renders of 1536 pixels square are read back
});
