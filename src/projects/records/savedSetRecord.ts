import type { AtlasRecord, CameraRecord, LayerValues, ReturnedImageRecord, SelectionRecord } from '../../projection/engine';
import { storeFailure, type StoreResult } from '../storeError';
import { FieldProblem, isRawRecord, readBlobKey, readChoice, readCount, readList, readNonEmptyText, readNumber, readObject, readOptional, readText, readTimestamp, type RawRecord } from './fieldReaders';
import { applyMigrationSteps, type MigrationSteps } from './migrateProjectRecord';
import { type GenerateSettingsRecord } from './projectRecords';
import { readMaskPlan, type MaskPlan } from './maskPlanRecord';
import { STORED_PROVIDERS } from './storedProviders';

const LAYER_COUNT = 6;
const FRACTION_SLACK = 1e-6; // rectangles are stored as fractions that were rounded when written
const RESOLUTION_KEYS: readonly GenerateSettingsRecord['resolutionKey'][] = ['1K', '2K', '2.8K', '4K', '8K'];

/** The set schema: 2 holds several images (custom R25); 3 adds `kind` and `maskPlan` (mask-mode R21); 4 lets a camera carry `relief` (bas-relief R11); 5 adds `blendRule` (engine R69). It is separate from the app-settings and project versions. */
export const SET_SCHEMA_VERSION = 5;
const MIN_RELIEF_SCALE_AT_FAR = 0.25; // bas-relief R11: a stored view keeps at least this share of its scale at its far plane
const RELIEF_SCALE_SLACK = 1e-9; // a fit at the smallest depth multiple lands a rounding error below the quarter
const UP_SLACK = 1e-6; // custom-cameras R12: how far an up axis may be from unit length, or from lying across the view

/** Which kind of projection this set is: the albedo colours of today, or flat material colours that become masks (mask-mode). */
export type SetKind = 'albedo' | 'mask';

// What one image was asked for (custom R26); quality is null for a set that was migrated from version 1, which did not record it.
export interface SheetRequestRecord {
  provider: GenerateSettingsRecord['provider'];
  modelId: string;
  resolutionKey: GenerateSettingsRecord['resolutionKey'];
  quality: string | null;
}

// A projection set as stored: everything the engine's ProjectionSetRecord holds (so the engine can read it as one), plus its project.
// atlases, images and sheetRequests have one entry per image, in the same order; cameras name their image by imageIndex.
export interface SavedSetRecord {
  schemaVersion: number;
  projectId: string;
  id: string;
  kind: SetKind;
  maskPlan?: MaskPlan; // present exactly when kind is 'mask'
  createdAt: string;
  prompt: string;
  enhancedPrompt?: string; // absent on a mask set
  provider: GenerateSettingsRecord['provider'];
  modelId: string;
  atlases: AtlasRecord[];
  cameras: CameraRecord[];
  selection: SelectionRecord;
  images: ReturnedImageRecord[];
  sheetRequests: SheetRequestRecord[];
  layerValues: LayerValues;
  maxAngleDeg?: number; // engine R55: 10 to 90; absent (a set from before the setting) reads as 90
  blendRule?: 'level'; // engine R60, R69: absent keeps the older rule
  status: 'ready' | 'needs-rebake';
  baked?: { sizePx: number; at: string }; // the picture this made is found through PictureRecord.origin, not from here
}

// Version 1 held one atlas, one returned image and no image index: it becomes a one-image set whose image keeps its file (custom R26).
function upgradeSetFromV1(record: RawRecord): RawRecord {
  const { atlas, returnedImage, cameras, ...rest } = record;
  const { sizePx, ...keptAtlas } = readObject(atlas, 'atlas');
  return {
    ...rest,
    atlases: [{ ...keptAtlas, canvas: { width: sizePx, height: sizePx }, kind: 'core' }],
    cameras: Array.isArray(cameras) ? cameras.map((camera) => (isRawRecord(camera) ? { ...camera, imageIndex: 0 } : camera)) : cameras,
    images: [returnedImage],
    sheetRequests: [{ provider: record['provider'], modelId: record['modelId'], resolutionKey: '1K', quality: null }],
  };
}

// 2 -> 3 (mask-mode R21): every earlier set is an albedo set with no plan.
const upgradeSetFromV2 = (record: RawRecord): RawRecord => ({ ...record, kind: 'albedo' });

// 3 -> 4 (bas-relief R11): every earlier camera is orthographic, so nothing is added.
const upgradeSetFromV3 = (record: RawRecord): RawRecord => record;

// 4 -> 5 (engine R69): every earlier set uses the older blend rule, which an absent field means.
const upgradeSetFromV4 = (record: RawRecord): RawRecord => record;

const SET_MIGRATION_STEPS: MigrationSteps = { 1: upgradeSetFromV1, 2: upgradeSetFromV2, 3: upgradeSetFromV3, 4: upgradeSetFromV4 };

function readCanvas(value: unknown, path: string): AtlasRecord['canvas'] {
  const raw = readObject(value, path);
  return { width: readCount(raw['width'], `${path}.width`, 1), height: readCount(raw['height'], `${path}.height`, 1) };
}

// One square side per placed camera, so the lists must have the same length.
function readAtlas(value: unknown, path: string): AtlasRecord {
  const raw = readObject(value, path);
  const cameraIds = readList(raw['cameraIds'], `${path}.cameraIds`, readNonEmptyText);
  const squarePx = readList(raw['squarePx'], `${path}.squarePx`, (item, itemPath) => readCount(item, itemPath, 1));
  if (cameraIds.length === 0) throw new FieldProblem(`${path}.cameraIds`);
  if (squarePx.length !== cameraIds.length) throw new FieldProblem(`${path}.squarePx`);
  return {
    canvas: readCanvas(raw['canvas'], `${path}.canvas`),
    kind: readChoice(raw['kind'], `${path}.kind`, ['core', 'aux'] as const),
    cameraIds,
    squarePx,
    layout: readChoice(raw['layout'], `${path}.layout`, ['trimmed', 'square'] as const),
    shrinkShare: Math.min(1, Math.max(0, readNumber(raw['shrinkShare'], `${path}.shrinkShare`))),
    droppedAuxIds: readList(raw['droppedAuxIds'], `${path}.droppedAuxIds`, readNonEmptyText),
  };
}

// A rectangle in fractions: four finite numbers, a positive width and height, inside 0..1.
function readFractionRect(value: unknown, path: string): void {
  const raw = readObject(value, path);
  const [x, y, w, h] = ['x', 'y', 'w', 'h'].map((key) => readNumber(raw[key], `${path}.${key}`)) as [number, number, number, number];
  const inside = x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 1 + FRACTION_SLACK && y + h <= 1 + FRACTION_SLACK;
  if (!inside) throw new FieldProblem(path);
}

// bas-relief R11: a relief the shaders can divide by: it shrinks, the frustum is centred on its axis, and the scale stays up to `far`.
function checkRelief(camera: RawRecord, path: string): void {
  const relief = readObject(camera['relief'], `${path}.relief`);
  const planeDistance = readNumber(relief['planeDistance'], `${path}.relief.planeDistance`);
  const shrinkPerUnit = readNumber(relief['shrinkPerUnit'], `${path}.relief.shrinkPerUnit`);
  const frustum = readObject(camera['frustum'], `${path}.relief.frustum`);
  const [left, right, bottom, top, far] = ['left', 'right', 'bottom', 'top', 'far'].map((key) => readNumber(frustum[key], `${path}.relief.frustum.${key}`)) as [number, number, number, number, number];
  if (!(right > 0 && top === right && left === -right && bottom === -right)) throw new FieldProblem(`${path}.relief.frustum`);
  const scaleAtFar = 1 - shrinkPerUnit * (far - planeDistance);
  if (!(shrinkPerUnit > 0 && scaleAtFar >= MIN_RELIEF_SCALE_AT_FAR - RELIEF_SCALE_SLACK)) throw new FieldProblem(`${path}.relief.shrinkPerUnit`);
}

const readTriple = (value: unknown, path: string): [number, number, number] => {
  const numbers = readList(value, path, readNumber);
  if (numbers.length !== 3) throw new FieldProblem(path);
  return numbers as [number, number, number];
};

// custom-cameras R12: an up axis the camera can be rebuilt from: unit length and not along the view.
function checkUp(camera: RawRecord, path: string): void {
  const up = readTriple(camera['up'], `${path}.up`);
  const position = readTriple(camera['position'], `${path}.position`);
  const target = readTriple(camera['target'], `${path}.target`);
  const view = position.map((coordinate, axis) => coordinate - target[axis]!);
  const length = Math.hypot(...up);
  const alongView = Math.abs(up.reduce((sum, component, axis) => sum + component * view[axis]!, 0)) / Math.hypot(...view);
  if (!(Math.abs(length - 1) <= UP_SLACK && alongView < 1 - UP_SLACK)) throw new FieldProblem(`${path}.up`);
}

// The engine owns the details of a camera or selection; the store only makes sure there is something it can hand back.
function readCamera(value: unknown, path: string): CameraRecord {
  const raw = readObject(value, path);
  readNonEmptyText(raw['id'], `${path}.id`);
  readFractionRect(raw['trimRect'], `${path}.trimRect`);
  readFractionRect(raw['cropRect'], `${path}.cropRect`);
  if (raw['imageIndex'] !== null) readCount(raw['imageIndex'], `${path}.imageIndex`); // null: the camera is on no image (custom R22)
  if (raw['relief'] !== undefined) checkRelief(raw, path);
  if (raw['up'] !== undefined) checkUp(raw, path);
  return raw as unknown as CameraRecord;
}

function readSelection(value: unknown, path: string): SelectionRecord {
  const raw = readObject(value, path);
  readObject(raw['options'], `${path}.options`);
  // R50: the aux ids are the required views then the fill views, and the required count says where they split.
  const auxCameraIds = readList(raw['auxCameraIds'], `${path}.auxCameraIds`, readNonEmptyText);
  if (readCount(raw['requiredAuxCount'], `${path}.requiredAuxCount`) > auxCameraIds.length) throw new FieldProblem(`${path}.requiredAuxCount`);
  return raw as unknown as SelectionRecord;
}

function readSheetImage(value: unknown, path: string): ReturnedImageRecord {
  const raw = readObject(value, path);
  return {
    blobKey: readBlobKey(raw['blobKey'], `${path}.blobKey`),
    sha256: readNonEmptyText(raw['sha256'], `${path}.sha256`),
    width: readCount(raw['width'], `${path}.width`, 1),
    height: readCount(raw['height'], `${path}.height`, 1),
    mime: readNonEmptyText(raw['mime'], `${path}.mime`),
  };
}

function readSheetRequest(value: unknown, path: string): SheetRequestRecord {
  const raw = readObject(value, path);
  return {
    provider: readChoice(raw['provider'], `${path}.provider`, STORED_PROVIDERS),
    modelId: readNonEmptyText(raw['modelId'], `${path}.modelId`),
    resolutionKey: readChoice(raw['resolutionKey'], `${path}.resolutionKey`, RESOLUTION_KEYS),
    quality: raw['quality'] === null ? null : readNonEmptyText(raw['quality'], `${path}.quality`),
  };
}

// Custom R26: the six core cameras come first, in layer order (Front, Right, Back, Left, Top, Bottom), then only aux cameras; ids are unique.
function checkCameraRoster(cameras: CameraRecord[]): void {
  if (cameras.length < LAYER_COUNT) throw new FieldProblem('cameras');
  cameras.forEach((camera, index) => {
    const isCoreSlot = index < LAYER_COUNT;
    if (isCoreSlot ? camera.role !== 'core' || camera.layerIndex !== index : camera.role !== 'aux') throw new FieldProblem(`cameras[${index}].role`);
    if (cameras.findIndex((other) => other.id === camera.id) !== index) throw new FieldProblem(`cameras[${index}].id`);
  });
}

// Custom R26: one atlas, image and request per image; every camera is on the image it names and in that image's atlas (or on none).
function checkImagesAgree(record: SavedSetRecord): void {
  const count = record.images.length;
  if (record.atlases.length !== count) throw new FieldProblem('atlases');
  if (record.sheetRequests.length !== count) throw new FieldProblem('sheetRequests');
  checkCameraRoster(record.cameras);
  record.atlases.forEach((atlas, index) => {
    if (new Set(atlas.cameraIds).size !== atlas.cameraIds.length) throw new FieldProblem(`atlases[${index}].cameraIds`);
    for (const id of atlas.cameraIds) {
      if (record.cameras.find((camera) => camera.id === id)?.imageIndex !== index) throw new FieldProblem(`atlases[${index}].cameraIds`);
    }
  });
  record.cameras.forEach((camera, index) => {
    if (camera.imageIndex === null) return;
    if (camera.imageIndex >= count || !record.atlases[camera.imageIndex]!.cameraIds.includes(camera.id)) throw new FieldProblem(`cameras[${index}].imageIndex`);
  });
  if (!record.cameras.some((camera) => camera.role === 'core' && camera.imageIndex !== null)) throw new FieldProblem('cameras'); // at least one core camera is enabled
}

// Engine R55: the stored max angle is 10 to 90 degrees (the engine's own range, kept here because projects may import engine types only).
export const MAX_ANGLE_RANGE_DEG = { min: 10, max: 90 } as const;

// Six numbers; anything outside 0..1 is pulled back in (engine data-model: clamped on load).
function readLayerValues(value: unknown, path: string): LayerValues {
  const raw = readObject(value, path);
  const v = readList(raw['v'], `${path}.v`, readNumber);
  if (v.length !== LAYER_COUNT) throw new FieldProblem(`${path}.v`);
  return { v: v.map((number) => Math.min(1, Math.max(0, number))) };
}

function readBaked(value: unknown, path: string): NonNullable<SavedSetRecord['baked']> {
  const raw = readObject(value, path);
  return { sizePx: readCount(raw['sizePx'], `${path}.sizePx`, 1), at: readTimestamp(raw['at'], `${path}.at`) };
}

// mask-mode R21: a mask set has a plan and no enhanced prompt; an albedo set has no plan.
function checkKindAgrees(record: SavedSetRecord): void {
  if (record.kind === 'mask' && (record.maskPlan === undefined || record.enhancedPrompt !== undefined)) throw new FieldProblem('maskPlan');
  if (record.kind === 'albedo' && record.maskPlan !== undefined) throw new FieldProblem('maskPlan');
}

function readSavedSetRecord(raw: RawRecord): SavedSetRecord {
  const record: SavedSetRecord = {
    schemaVersion: SET_SCHEMA_VERSION,
    projectId: readNonEmptyText(raw['projectId'], 'projectId'),
    id: readNonEmptyText(raw['id'], 'id'),
    kind: readChoice(raw['kind'], 'kind', ['albedo', 'mask'] as const),
    createdAt: readTimestamp(raw['createdAt'], 'createdAt'),
    prompt: readText(raw['prompt'], 'prompt'),
    provider: readChoice(raw['provider'], 'provider', STORED_PROVIDERS),
    modelId: readText(raw['modelId'], 'modelId'),
    atlases: readList(raw['atlases'], 'atlases', readAtlas),
    cameras: readList(raw['cameras'], 'cameras', readCamera),
    selection: readSelection(raw['selection'], 'selection'),
    images: readList(raw['images'], 'images', readSheetImage),
    sheetRequests: readList(raw['sheetRequests'], 'sheetRequests', readSheetRequest),
    layerValues: readLayerValues(raw['layerValues'], 'layerValues'),
    status: readChoice(raw['status'], 'status', ['ready', 'needs-rebake'] as const),
  };
  const enhancedPrompt = readOptional(raw['enhancedPrompt'], (present) => readText(present, 'enhancedPrompt'));
  if (enhancedPrompt !== undefined) record.enhancedPrompt = enhancedPrompt;
  const baked = readOptional(raw['baked'], (present) => readBaked(present, 'baked'));
  if (baked) record.baked = baked;
  const maxAngleDeg = readOptional(raw['maxAngleDeg'], (present) => Math.min(MAX_ANGLE_RANGE_DEG.max, Math.max(MAX_ANGLE_RANGE_DEG.min, readNumber(present, 'maxAngleDeg')))); // pulled into the range, like the layer values on load
  if (maxAngleDeg !== undefined) record.maxAngleDeg = maxAngleDeg;
  const blendRule = readOptional(raw['blendRule'], (present) => readChoice(present, 'blendRule', ['level'] as const));
  if (blendRule) record.blendRule = blendRule;
  const maskPlan = readOptional(raw['maskPlan'], (present) => readMaskPlan(present, 'maskPlan', readNonEmptyText(raw['id'], 'id')));
  if (maskPlan) record.maskPlan = maskPlan;
  checkKindAgrees(record);
  checkImagesAgree(record);
  return record;
}

// Loads a stored set: upgrades older versions, refuses newer ones and checks its fields, dropping the ones it does not know.
export function migrateSavedSetRecord(raw: unknown): StoreResult<SavedSetRecord> {
  const upgraded = applyMigrationSteps(raw, SET_SCHEMA_VERSION, SET_MIGRATION_STEPS);
  if (!upgraded.ok) return upgraded;
  try {
    return { ok: true, value: readSavedSetRecord(upgraded.value) };
  } catch (problem) {
    if (problem instanceof FieldProblem) return storeFailure('corrupt', problem.message);
    throw problem;
  }
}
