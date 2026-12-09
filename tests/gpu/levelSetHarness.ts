// Engine R60-R68 on the real GPU, through the session: level sets, where the layer value and the brush make one level per spot.
import { DataUtils, Mesh, OrthographicCamera, Scene, Vector3, WebGLRenderTarget, type Material } from 'three';
import type { ProjectionSession } from '../../src/projection/engine/ProjectionSession';
import { createSession } from '../../src/projection/engine/session/createSession';
import type { BrushTileRecord } from '../../src/projection/engine/session/sessionTypes';
import { createViewCamera } from '../../src/projection/engine/rig/viewProjection';
import { addDragStep, computeHoldLevel, computeLevel, computeLevelExclusiveness, computeStoredBrush, moveLevel, NO_DRAG_STEPS } from '../../src/projection/engine/weights/levelRule';
import type { RigCameraRecord } from '../../src/projection/engine/rig/rigTypes';
import { findSurfacePoint, prepareInputs } from './sessionHarness';

const SIDE = 512;
const SAME = 2; // 8-bit levels

interface Rig {
  session: ProjectionSession;
  point: [number, number, number];
  layerPoint(layer: number): [number, number, number]; // a surface point that layer's camera sees
  drawMs(width: number, height: number, draws: number): number;
  cameras: RigCameraRecord[];
  renderer: { forceContextLoss(): void };
  tiles: Map<string, Uint16Array>; // what the store would hold
  picture(material?: Material): Uint8Array;
  pixelOfPoint(): number;
  save(): Promise<number>; // exports into `tiles`; returns how many tiles changed
  close(): void;
}

const nameOf = (tile: BrushTileRecord): string => `${tile.layerIndex}/${tile.tx}/${tile.ty}`;

async function openRig(blendRule: 'level' | undefined, atlasPx = 2048): Promise<Rig> {
  const inputs = await prepareInputs(undefined, 0, atlasPx);
  if ('errorCode' in inputs) throw new Error(inputs.errorCode);
  const { renderer, model, bitmap } = inputs;
  const set = { ...inputs.set, ...(blendRule ? { blendRule } : {}) };
  const opened = await createSession(renderer, model, set, bitmap, [], {});
  if (!opened.ok) throw new Error(opened.error.code);
  const session = opened.value;
  const point = findSurfacePoint(model, set.cameras[0]!, set.cameras[1]!);
  // Looks at the point from between cameras 0 and 1, so both layers and their overlap are in view.
  const camera = new OrthographicCamera(-1.1, 1.1, 1.1, -1.1, 0.1, 20);
  const direction = new Vector3().addVectors(createViewCamera(set.cameras[0]!).position, createViewCamera(set.cameras[1]!).position).normalize();
  camera.position.copy(direction).multiplyScalar(5);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const target = new WebGLRenderTarget(SIDE, SIDE);
  const mesh = new Mesh(model.geometry);
  const scene = new Scene();
  scene.add(mesh);
  session.liveBlendMaterial.uniforms.uUnlit!.value = 1;
  const tiles = new Map<string, Uint16Array>();
  return {
    session,
    point,
    tiles,
    cameras: set.cameras,
    renderer,
    layerPoint: (layer) => findSurfacePoint(model, set.cameras[layer]!),
    // The GPU's milliseconds per draw of the live blend on a screen of this size: every draw shades the whole model
    // (no depth test); the median of seven runs.
    drawMs(width, height, draws) {
      const material = session.liveBlendMaterial;
      mesh.material = material;
      target.setSize(width, height);
      material.depthTest = false;
      renderer.setRenderTarget(target);
      const finish = (): void => renderer.readRenderTargetPixels(target, 0, 0, 1, 1, new Uint8Array(4));
      renderer.render(scene, camera);
      finish();
      renderer.autoClear = false;
      const runs = Array.from({ length: 7 }, () => {
        const started = performance.now();
        for (let i = 0; i < draws; i += 1) renderer.render(scene, camera);
        finish();
        return (performance.now() - started) / draws;
      });
      renderer.autoClear = true;
      material.depthTest = true;
      renderer.setRenderTarget(null);
      target.setSize(SIDE, SIDE);
      return runs.sort((a, b) => a - b)[3]!;
    },
    picture(material = session.liveBlendMaterial) {
      mesh.material = material;
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, 1);
      renderer.clear();
      renderer.render(scene, camera);
      const pixels = new Uint8Array(SIDE * SIDE * 4);
      renderer.readRenderTargetPixels(target, 0, 0, SIDE, SIDE, pixels);
      renderer.setRenderTarget(null);
      return pixels;
    },
    pixelOfPoint() {
      const ndc = new Vector3(...point).project(camera);
      return (Math.floor(((ndc.y + 1) / 2) * SIDE) * SIDE + Math.floor(((ndc.x + 1) / 2) * SIDE)) * 4;
    },
    async save() {
      await session.settled();
      const state = session.exportState();
      if (!state.ok) throw new Error(state.error.code);
      for (const tile of state.value.changedBrushTiles) tiles.set(nameOf(tile), tile.halfFloats); // never written again (R68)
      return state.value.changedBrushTiles.length;
    },
    close() {
      session.dispose();
      target.dispose();
      inputs.close();
    },
  };
}

function only(session: ProjectionSession, layer: number): void {
  for (let i = 0; i < 6; i += 1) session.setLayerActive(i, i === layer);
}

function dragLayer(session: ProjectionSession, amounts: number[]): void {
  session.beginStroke();
  for (const amount of amounts) session.applyLayerDrag({ op: 'add-remove', amount });
  session.endStroke();
}

function differing(a: Uint8Array, b: Uint8Array, where?: (i: number) => boolean): number {
  let count = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (where && !where(i)) continue;
    if (Math.abs(a[i]! - b[i]!) > SAME || Math.abs(a[i + 1]! - b[i + 1]!) > SAME || Math.abs(a[i + 2]! - b[i + 2]!) > SAME) count += 1;
  }
  return count;
}

// How many of the 3 x 3 (reach 1) or 5 x 5 (reach 2) pixels around pixel i pass.
function countAround(i: number, reach: number, passes: (j: number) => boolean): number {
  const [x, y] = [(i / 4) % SIDE, Math.floor(i / 4 / SIDE)];
  let count = 0;
  for (let v = Math.max(0, y - reach); v <= Math.min(SIDE - 1, y + reach); v += 1) {
    for (let u = Math.max(0, x - reach); u <= Math.min(SIDE - 1, x + reach); u += 1) if (passes((v * SIDE + u) * 4)) count += 1;
  }
  return count;
}

const colourAt =(picture: Uint8Array, i: number): number[] => [picture[i]!, picture[i + 1]!, picture[i + 2]!];
const copyTiles = (tiles: Map<string, Uint16Array>): Map<string, Uint16Array> => new Map([...tiles].map(([name, halves]) => [name, halves.slice()]));

// The largest and smallest stored brush value of one layer in the saved tiles (1 when it has none).
function storedRange(tiles: Map<string, Uint16Array>, layer: number): { min: number; max: number } {
  let min = 1;
  let max = 1;
  for (const [name, halves] of tiles) {
    if (!name.startsWith(`${layer}/`)) continue;
    for (const half of halves) {
      const value = DataUtils.fromHalfFloat(half);
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  return { min, max };
}

// R63, R65, R66, R67: layer 1 raised to the top, then layer 0 raised to the top over it.
export async function levelOverlapFixture() {
  const rig = await openRig('level');
  const { session } = rig;
  try {
    const at = rig.pixelOfPoint();
    only(session, 1);
    dragLayer(session, [2]);
    const savedAfterFirst = await rig.save();
    const secondOnTop = rig.picture();
    only(session, 0);
    session.beginStroke();
    session.applyLayerDrag({ op: 'add-remove', amount: 0.7 });
    session.applyLayerDrag({ op: 'add-remove', amount: 1.3 });
    const preview = rig.picture();
    const valuesDuring = [...session.getSnapshot().layerValues.v];
    session.endStroke();
    const released = rig.picture();
    const savedAfterSecond = await rig.save();
    const tilesAfter = copyTiles(rig.tiles);
    const flash = session.layerCoverageMaterial(0);
    if (!flash.ok) throw new Error(flash.error.code);
    flash.value.opacity = 1; // the flash at full: red is non-zero exactly where layer 0 sees the surface
    const coverage = rig.picture(flash.value);
    const seenByFirst = differing(coverage, new Uint8Array(coverage.length));
    // The blend and the flash may disagree on the outline's own pixel (older sets too), so "outside" starts one pixel out.
    const clearOfFirst = (i: number): boolean => countAround(i, 1, (j) => coverage[j]! > 0) === 0;
    // A preview difference with 20 of its 25 neighbours differing is part of an area, not of a line or a dot.
    const apart = (j: number): boolean => differing(preview.subarray(j, j + 4), released.subarray(j, j + 4)) > 0;
    let previewInAreas = 0;
    for (let i = 0; i < released.length; i += 4) if (apart(i) && countAround(i, 2, apart) >= 20) previewInAreas += 1;
    session.undo();
    await session.settled();
    const undone = rig.picture();
    const valuesUndone = [...session.getSnapshot().layerValues.v];
    session.redo();
    await session.settled();
    const redone = rig.picture();
    return {
      valuesDuring,
      valuesUndone,
      pointBefore: colourAt(secondOnTop, at),
      pointAfter: colourAt(released, at),
      previewDiffers: differing(preview, released),
      previewInAreas,
      outsideChanged: differing(secondOnTop, released, clearOfFirst),
      insideChanged: differing(secondOnTop, released),
      seenByFirst,
      savedAfterFirst,
      savedAfterSecond,
      secondLayerRange: storedRange(tilesAfter, 1),
      firstLayerTiles: [...tilesAfter.keys()].filter((name) => name.startsWith('0/')).length,
      undoDiffers: differing(undone, secondOnTop),
      redoDiffers: differing(redone, released),
      canUndo: session.getSnapshot().canUndo,
    };
  } finally {
    rig.close();
  }
}

// R65: stored brush values at points all over the sphere. The five other layers are raised, then the front layer over them,
// then layer 1 again. A layer must be held (level 0.9) exactly where a layer raised after it sees the point, and untouched
// elsewhere. Points within 3 degrees of a cut-off are left out.
export async function levelPlacementFixture(atlasPx: number) {
  const rig = await openRig('level', atlasPx);
  const { session, cameras } = rig;
  try {
    const CUT = 75;
    session.setMaxAngle(CUT);
    const mapSizePx = session.liveBlendMaterial.uniforms.uMapSize!.value as number;
    const bases = cameras.slice(0, 6).map((record) => {
      const view = createViewCamera(record);
      const column = (i: number): Vector3 => new Vector3().setFromMatrixColumn(view.matrixWorld, i).normalize();
      return { position: view.position.clone(), right: column(0), up: column(1), towards: column(2), half: record.frustum.right };
    });
    const angle = (point: Vector3, layer: number): number => (Math.acos(Math.min(1, Math.max(-1, point.dot(bases[layer]!.towards)))) * 180) / Math.PI;
    const storedAt = (layer: number, point: Vector3): number => {
      const { position, right, up, half } = bases[layer]!;
      const rel = point.clone().sub(position);
      const pixel = (along: Vector3): number => Math.min(mapSizePx - 1, Math.max(0, Math.floor((rel.dot(along) / half) * 0.5 * mapSizePx + mapSizePx / 2)));
      const x = pixel(right);
      const y = pixel(up);
      const tile = rig.tiles.get(`${layer}/${Math.floor(x / 64)}/${Math.floor(y / 64)}`);
      return tile ? DataUtils.fromHalfFloat(tile[(y % 64) * 64 + (x % 64)]!) : 1;
    };
    const check = (isHeld: (layer: number, point: Vector3) => boolean, raised: number[]) => {
      const counts = { held: 0, kept: 0, wrong: 0, sample: [] as object[], mapSizePx };
      for (let lat = -80; lat <= 80; lat += 5) {
        for (let lon = 0; lon < 360; lon += 5) {
          const a = (lat * Math.PI) / 180;
          const o = (lon * Math.PI) / 180;
          const point = new Vector3(Math.sin(o) * Math.cos(a), Math.sin(a), Math.cos(o) * Math.cos(a));
          if (raised.some((layer) => Math.abs(angle(point, layer) - CUT) < 3)) continue;
          for (let layer = 0; layer < 6; layer += 1) {
            if (angle(point, layer) > 65) continue;
            const expected = isHeld(layer, point) ? 0.8 : 1;
            if (Math.abs(storedAt(layer, point) - expected) > 0.01) {
              counts.wrong += 1;
              if (counts.sample.length < 6 && counts.wrong % 97 === 1) counts.sample.push({ layer, lat, lon, front: Math.round(angle(point, 0)), own: Math.round(angle(point, layer)), got: storedAt(layer, point), expected });
            }
            else if (expected < 1) counts.held += 1;
            else counts.kept += 1;
          }
        }
      }
      return counts;
    };
    for (let i = 0; i < 6; i += 1) session.setLayerActive(i, i > 0);
    dragLayer(session, [2]);
    only(session, 0);
    dragLayer(session, [2]);
    await rig.save();
    const frontOnTop = check((layer, point) => layer !== 0 && angle(point, 0) < CUT, [0]);
    only(session, 1);
    dragLayer(session, [2]);
    await rig.save();
    const againOnTop = check((layer, point) => layer !== 1 && (angle(point, 1) < CUT || (layer !== 0 && angle(point, 0) < CUT)), [0, 1]);
    return { frontOnTop, againOnTop };
  } finally {
    rig.close();
  }
}

// R63, R65: random runs of Layer drags (one or two active layers each) from a seed, the stored brush values at points all over
// the sphere against the CPU rule after every run. `lost` counts spots where a layer dragged to the top left another above 0.9.
export async function levelHistoryFixture(histories: number, drags = 4, seed = 1) {
  const rig = await openRig('level', 1024);
  const { session, cameras } = rig;
  try {
    const CUT = 75;
    session.setMaxAngle(CUT);
    const mapSizePx = session.liveBlendMaterial.uniforms.uMapSize!.value as number;
    const views = cameras.slice(0, 6).map((record) => {
      const view = createViewCamera(record);
      const column = (i: number): Vector3 => new Vector3().setFromMatrixColumn(view.matrixWorld, i).normalize();
      return { position: view.position.clone(), right: column(0), up: column(1), towards: column(2), half: record.frustum.right };
    });
    const points: { texels: { name: string; at: number }[]; sees: boolean[]; read: boolean[] }[] = [];
    for (let lat = -80; lat <= 80; lat += 10) {
      for (let lon = 0; lon < 360; lon += 10) {
        const [a, o] = [(lat * Math.PI) / 180, (lon * Math.PI) / 180];
        const point = new Vector3(Math.sin(o) * Math.cos(a), Math.sin(a), Math.cos(o) * Math.cos(a));
        const angles = views.map((view) => (Math.acos(Math.min(1, Math.max(-1, point.dot(view.towards)))) * 180) / Math.PI);
        if (angles.some((angle) => Math.abs(angle - CUT) < 3)) continue; // every takeover's edge lies on some cut-off
        const texels = views.map(({ position, right, up, half }, layer) => {
          const rel = point.clone().sub(position);
          const pixel = (along: Vector3): number => Math.min(mapSizePx - 1, Math.max(0, Math.floor((rel.dot(along) / half) * 0.5 * mapSizePx + mapSizePx / 2)));
          const [x, y] = [pixel(right), pixel(up)];
          return { name: `${layer}/${Math.floor(x / 64)}/${Math.floor(y / 64)}`, at: (y % 64) * 64 + (x % 64) };
        });
        points.push({ texels, sees: angles.map((angle) => angle < CUT), read: angles.map((angle) => angle <= 65) });
      }
    }
    let state = seed;
    const random = (): number => {
      state = (state * 48271) % 2147483647;
      return state / 2147483647;
    };
    const result = { histories, checked: 0, held: 0, wrong: 0, wins: 0, lost: 0, sample: [] as object[] };
    for (let history = 0; history < histories; history += 1) {
      session.resetAll();
      await rig.save();
      rig.tiles.clear(); // every brush value is 1 again, which an absent tile reads as
      const model = points.map(() => [1, 1, 1, 1, 1, 1]); // stored brush values
      let raised = false; // whether the last drag went up
      for (let drag = 0; drag < drags; drag += 1) {
        const first = Math.floor(random() * 6);
        const second = random() < 0.3 ? Math.floor(random() * 6) : first;
        for (let layer = 0; layer < 6; layer += 1) session.setLayerActive(layer, layer === first || layer === second);
        const roll = random();
        const amount = roll < 0.35 ? 1 : roll < 0.5 ? -1 : random() * 1.2 - 0.5;
        const applied = Math.min(1, Math.max(-1, amount));
        raised = applied > 0;
        const base = [...session.getSnapshot().layerValues.v];
        dragLayer(session, [amount]);
        await session.settled();
        const values = session.getSnapshot().layerValues.v;
        const steps = addDragStep(NO_DRAG_STEPS, applied);
        const dragged = (layer: number): boolean => layer === first || layer === second;
        points.forEach((point, p) => {
          const g = model[p]!;
          const reached = [0, 1, 2, 3, 4, 5].map((j) => (dragged(j) && point.sees[j] ? moveLevel(computeLevel(base[j]!, g[j]!), steps) : 0));
          const taking = applied > 0 ? Math.max(...reached.map(computeLevelExclusiveness)) : 0;
          for (let layer = 0; layer < 6; layer += 1) {
            if (!point.sees[layer]) continue; // never written
            if (dragged(layer)) {
              if (g[layer] !== 1) g[layer] = computeStoredBrush(moveLevel(computeLevel(base[layer]!, g[layer]!), steps), values[layer]!);
            } else if (taking > 0 && computeLevel(values[layer]!, g[layer]!) > computeHoldLevel(taking)) {
              g[layer] = computeStoredBrush(computeHoldLevel(taking), values[layer]!);
            }
          }
        });
      }
      await rig.save();
      const values = session.getSnapshot().layerValues.v;
      points.forEach((point, p) => {
        for (let layer = 0; layer < 6; layer += 1) {
          if (!point.read[layer]) continue;
          const { name, at } = point.texels[layer]!;
          const tile = rig.tiles.get(name);
          const stored = tile ? DataUtils.fromHalfFloat(tile[at]!) : 1;
          result.checked += 1;
          if (model[p]![layer] !== 1) result.held += 1;
          if (Math.abs(computeLevel(values[layer]!, stored) - computeLevel(values[layer]!, model[p]![layer]!)) > 0.006) {
            result.wrong += 1;
            if (result.sample.length < 5) result.sample.push({ history, layer, got: stored, expected: model[p]![layer], value: values[layer] });
          }
        }
      });
      // The last run's drag, if it reached the top: no other layer stands above the exclusive start where it sees.
      const actives = session.getSnapshot().activeLayers as unknown as boolean[];
      points.forEach((point) => {
        const levelAt = (layer: number): number => {
          const { name, at } = point.texels[layer]!;
          const tile = rig.tiles.get(name);
          return computeLevel(values[layer]!, tile ? DataUtils.fromHalfFloat(tile[at]!) : 1);
        };
        if (!raised || ![0, 1, 2, 3, 4, 5].some((j) => actives[j] && point.read[j] && levelAt(j) > 0.999)) return;
        for (let layer = 0; layer < 6; layer += 1) {
          if (actives[layer] || !point.read[layer]) continue;
          if (levelAt(layer) > 0.906) result.lost += 1;
          else result.wins += 1;
        }
      });
    }
    return result;
  } finally {
    rig.close();
  }
}

// R62, R65: brush targets are levels, and a brush Add over a layer at the top takes the spot.
export async function levelBrushFixture() {
  const rig = await openRig('level');
  const { session, point } = rig;
  const stroke = (op: 'add' | 'remove' | 'restore' | 'equalize'): void => {
    session.beginStroke();
    session.stamp({ point, radiusWorld: 0.25, hardness: 1, strength: 1, op });
    session.endStroke();
  };
  try {
    const at = rig.pixelOfPoint();
    only(session, 1);
    dragLayer(session, [2]);
    const before = rig.picture();
    only(session, 0);
    stroke('add');
    await rig.save();
    const taken = rig.picture();
    const added = storedRange(rig.tiles, 0);
    const yielded = storedRange(rig.tiles, 1);
    stroke('remove');
    await rig.save();
    const removed = storedRange(rig.tiles, 0);
    stroke('restore');
    await rig.save();
    const restored = storedRange(rig.tiles, 0);
    stroke('equalize');
    await rig.save();
    const equalized = storedRange(rig.tiles, 0);
    const corner = (i: number): boolean => Math.abs(i - at) / 4 > SIDE * 120; // more than 120 rows from the point
    return { pointBefore: colourAt(before, at), pointTaken: colourAt(taken, at), farChanged: differing(before, taken, corner), added, yielded, removed, restored, equalized };
  } finally {
    rig.close();
  }
}

function exportNow(session: ProjectionSession) {
  const state = session.exportState();
  if (!state.ok) throw new Error(state.error.code);
  return state.value;
}

// R68, R70: what is exported belongs together however early it is asked for, and a level stroke ends without reading on the spot.
export async function levelSaveFixture() {
  const rig = await openRig('level');
  const { session, point } = rig;
  try {
    only(session, 1);
    dragLayer(session, [2]);
    await rig.save();
    only(session, 0);
    dragLayer(session, [2]);
    const dragSettling = session.settling;
    const early = exportNow(session);
    const dragSettlingAfterExport = session.settling;
    session.beginStroke();
    session.applyLayerDrag({ op: 'add-remove', amount: -0.4 });
    const open = exportNow(session);
    const shown = session.getSnapshot().layerValues.v[0]!;
    session.endStroke();
    await rig.save();
    only(session, 1);
    session.beginStroke();
    session.stamp({ point, radiusWorld: 0.5, hardness: 1, strength: 1, op: 'add' });
    session.endStroke();
    const strokeSettling = session.settling;
    const stroke = exportNow(session);
    return {
      dragSettling,
      dragSettlingAfterExport,
      earlyValue: early.layerValues.v[0]!,
      earlyTiles: early.changedBrushTiles.length,
      openValue: open.layerValues.v[0]!,
      openTiles: open.changedBrushTiles.length,
      shown,
      strokeSettling,
      strokeTiles: stroke.changedBrushTiles.length,
    };
  } finally {
    rig.close();
  }
}

// R70: the context goes while a release is on its way: that release is undone, in the values and the tiles.
export async function levelLostReleaseFixture() {
  const rig = await openRig('level');
  const { session } = rig;
  try {
    only(session, 1);
    dragLayer(session, [2]);
    await rig.save();
    const before = [...session.getSnapshot().layerValues.v];
    only(session, 0);
    dragLayer(session, [2]);
    rig.renderer.forceContextLoss();
    const state = exportNow(session); // before the lost event arrives
    await new Promise((resolve) => setTimeout(resolve, 200));
    await session.settled();
    const snapshot = session.getSnapshot();
    return { before, exported: state.layerValues.v, tiles: state.changedBrushTiles.length, shown: [...snapshot.layerValues.v], canUndo: snapshot.canUndo, phase: snapshot.phase, settling: session.settling };
  } finally {
    rig.close();
  }
}

// The saved brush value of one layer's map where that layer's camera sees the point.
function storedAt(rig: Rig, layer: number, point: Vector3): number {
  const view = createViewCamera(rig.cameras[layer]!);
  const rel = point.clone().sub(view.position);
  const mapSizePx = rig.session.liveBlendMaterial.uniforms.uMapSize!.value as number;
  const pixel = (column: number): number => Math.floor((rel.dot(new Vector3().setFromMatrixColumn(view.matrixWorld, column).normalize()) / rig.cameras[layer]!.frustum.right) * 0.5 * mapSizePx + mapSizePx / 2);
  const [x, y] = [pixel(0), pixel(1)];
  const tile = rig.tiles.get(`${layer}/${Math.floor(x / 64)}/${Math.floor(y / 64)}`);
  return tile ? DataUtils.fromHalfFloat(tile[(y % 64) * 64 + (x % 64)]!) : 1;
}

// R65: a layer raised earlier in the same stroke yields to the next one.
export async function levelSameStrokeFixture() {
  const rig = await openRig('level');
  const { session, point } = rig;
  try {
    const add = (layer: number): void => {
      only(session, layer);
      session.stamp({ point, radiusWorld: 0.25, hardness: 1, strength: 1, op: 'add' });
    };
    session.beginStroke();
    add(1);
    add(0);
    session.endStroke();
    await rig.save();
    return { first: storedAt(rig, 1, new Vector3(...point)), second: storedAt(rig, 0, new Vector3(...point)) };
  } finally {
    rig.close();
  }
}

// R59, R65: the brush angle limits where the raising layer takes the spot, not which layers yield there.
export async function levelBrushAngleFixture() {
  const rig = await openRig('level');
  const { session, cameras } = rig;
  try {
    const towards = [0, 1].map((layer) => createViewCamera(cameras[layer]!).position.clone().normalize());
    const axis = new Vector3().crossVectors(towards[0]!, towards[1]!).normalize();
    // 25 degrees from camera 0 towards camera 1, so camera 1 still sees it, at more than the brush's 40.
    const point = towards[0]!.clone().applyAxisAngle(axis, (25 * Math.PI) / 180);
    only(session, 1);
    dragLayer(session, [2]);
    only(session, 0);
    session.beginStroke();
    session.stamp({ point: point.toArray() as [number, number, number], radiusWorld: 0.15, hardness: 1, strength: 1, op: 'add', maxAngleDeg: 40 });
    session.endStroke();
    await rig.save();
    const degrees = (layer: number): number => Math.round((point.angleTo(towards[layer]!) * 180) / Math.PI);
    return { angles: [degrees(0), degrees(1)], raised: storedAt(rig, 0, point), yielded: storedAt(rig, 1, point) };
  } finally {
    rig.close();
  }
}

// R63: a brushed patch keeps its lead while the layer is lowered, and fades to nothing when dragged on.
export async function levelCarryFixture() {
  const rig = await openRig('level');
  const { session, point } = rig;
  try {
    only(session, 0);
    session.beginStroke();
    session.stamp({ point, radiusWorld: 0.25, hardness: 1, strength: 0.6, op: 'add' });
    session.endStroke();
    await rig.save();
    const brushed = storedRange(rig.tiles, 0);
    dragLayer(session, [-0.2]);
    await rig.save();
    const lowered = storedRange(rig.tiles, 0);
    dragLayer(session, [-2]);
    await rig.save();
    const zeroed = storedRange(rig.tiles, 0);
    return { brushed, lowered, zeroed, values: [...session.getSnapshot().layerValues.v] };
  } finally {
    rig.close();
  }
}

// R60: where only one control was used, a level set draws as an older set does (the drag stays below the exclusive range).
export async function levelSameAsOlderFixture() {
  const pictures: Uint8Array[][] = [];
  for (const rule of ['level', undefined] as const) {
    const rig = await openRig(rule);
    try {
      const shots = [rig.picture()];
      only(rig.session, 0);
      dragLayer(rig.session, [0.3]);
      shots.push(rig.picture());
      dragLayer(rig.session, [-0.6]);
      shots.push(rig.picture());
      rig.session.resetAll();
      await rig.session.settled();
      rig.session.beginStroke();
      rig.session.stamp({ point: rig.point, radiusWorld: 0.4, hardness: 0.5, strength: 0.7, op: 'add' });
      rig.session.endStroke();
      shots.push(rig.picture());
      pictures.push(shots);
    } finally {
      rig.close();
    }
  }
  return pictures[0]!.map((shot, i) => differing(shot, pictures[1]![i]!));
}

// Brushes everything each layer's camera sees.
async function brushEverything(rig: Rig): Promise<void> {
  const { session } = rig;
  for (let layer = 0; layer < 6; layer += 1) {
    only(session, layer);
    session.beginStroke();
    session.stamp({ point: rig.layerPoint(layer), radiusWorld: 4, hardness: 1, strength: 0.3, op: 'add' });
    session.endStroke();
  }
  await rig.save();
  for (let i = 0; i < 6; i += 1) session.setLayerActive(i, true);
}

// R68: the time of a frame of the live blend while an upward Layer drag is open on brushed layers, one rule against the other,
// at the given screen size.
export async function levelFrameFixture(atlasPx: number, width = 3840, height = 2160) {
  const means: number[] = [];
  for (const rule of ['level', undefined] as const) {
    const rig = await openRig(rule, atlasPx);
    try {
      await brushEverything(rig);
      only(rig.session, 0);
      rig.session.beginStroke();
      rig.session.applyLayerDrag({ op: 'add-remove', amount: 0.45 });
      means.push(rig.drawMs(width, height, 200));
      rig.session.endStroke();
      await rig.session.settled();
    } finally {
      rig.close();
    }
  }
  const round = (ms: number): number => Math.round(ms * 1000) / 1000;
  return { levelMs: round(means[0]!), olderMs: round(means[1]!), extraMs: round(means[0]! - means[1]!) };
}

// R68: while an asynchronous copy is on its way, ordinary reads of the GPU still return what is there.
export async function levelReadDuringCopyFixture() {
  const rig = await openRig('level');
  const { session } = rig;
  try {
    only(session, 0);
    session.beginStroke();
    session.stamp({ point: rig.point, radiusWorld: 0.3, hardness: 1, strength: 1, op: 'add' });
    session.endStroke();
    const idle = rig.picture();
    dragLayer(session, [-0.1]);
    const during = rig.picture(); // the copy is still pending here
    await session.settled();
    const after = rig.picture();
    const lit = (shot: Uint8Array): number => differing(shot, new Uint8Array(shot.length));
    return { lit: [lit(idle), lit(during), lit(after)], duringDiffers: differing(during, after) };
  } finally {
    rig.close();
  }
}

// R68: with all six maps brushed as far as their cameras see, the longest main-thread gap from release until the changes are exported.
export async function levelStallFixture(atlasPx: number) {
  const rig = await openRig('level', atlasPx);
  const { session } = rig;
  try {
    await brushEverything(rig);
    const brushedTiles = rig.tiles.size;
    const first = performance.now();
    dragLayer(session, [-0.1]); // the first release of this session
    const firstReleaseMs = performance.now() - first;
    await rig.save();

    let longest = 0;
    let running = true;
    let last = performance.now();
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      const now = performance.now();
      longest = Math.max(longest, now - last);
      last = now;
      if (running) channel.port2.postMessage(0);
    };
    channel.port2.postMessage(0);
    await new Promise((resolve) => setTimeout(resolve, 50));
    longest = 0;
    last = performance.now();
    let releaseMs = performance.now();
    session.beginStroke();
    session.applyLayerDrag({ op: 'add-remove', amount: -0.55 }); // every brushed value changes
    session.endStroke();
    releaseMs = performance.now() - releaseMs;
    const changed = await rig.save();
    await new Promise((resolve) => setTimeout(resolve, 0));
    running = false;
    // The saved tiles against the GPU's maps, read one by one.
    const store = (session as unknown as { brush: { readTile(key: { layer: number; tx: number; ty: number }): Uint16Array } }).brush;
    let wrong = 0;
    for (const [name, halves] of rig.tiles) {
      const [layer, tx, ty] = name.split('/').map(Number) as [number, number, number];
      const onGpu = store.readTile({ layer, tx, ty });
      if (halves.some((half, i) => half !== onGpu[i])) wrong += 1;
    }

    rig.picture(); // nothing else left for the GPU to do
    let undoMs = performance.now();
    session.undo();
    const undoCallMs = performance.now() - undoMs; // the thread is blocked this long
    rig.picture();
    undoMs = performance.now() - undoMs; // until the GPU shows it
    await session.settled();
    const restored = await rig.save();
    const round = (ms: number): number => Math.round(ms * 10) / 10;
    return { brushedTiles, changed, restored, wrong, firstReleaseMs: round(firstReleaseMs), releaseMs: round(releaseMs), longestMs: round(longest), undoCallMs: round(undoCallMs), undoMs: round(undoMs) };
  } finally {
    rig.close();
  }
}
