import type { AtlasRecord, CameraRecord, LayerValues, ReturnedImageRecord, SelectionRecord } from '../../projection/engine';
import { storeFailure, type StoreResult } from '../storeError';
import { FieldProblem, readBlobKey, readChoice, readCount, readList, readNonEmptyText, readNumber, readObject, readOptional, readText, readTimestamp, type RawRecord } from './fieldReaders';
import { applyMigrationSteps, type MigrationSteps } from './migrateProjectRecord';
import { CURRENT_SCHEMA_VERSION, type GenerateSettingsRecord } from './projectRecords';

const LAYER_COUNT = 6;
const FRACTION_SLACK = 1e-6; // rectangles are stored as fractions that were rounded when written

// A projection set as stored: everything the engine's ProjectionSetRecord holds (so the engine can read it as one), plus its project.
export interface SavedSetRecord {
  schemaVersion: number;
  projectId: string;
  id: string;
  createdAt: string;
  prompt: string;
  enhancedPrompt?: string;
  provider: GenerateSettingsRecord['provider'];
  modelId: string;
  atlas: AtlasRecord;
  cameras: CameraRecord[];
  selection: SelectionRecord;
  returnedImage: ReturnedImageRecord;
  layerValues: LayerValues;
  status: 'ready' | 'needs-rebake';
  baked?: { textureKey: string; sizePx: number; at: string };
}

const SET_MIGRATION_STEPS: MigrationSteps = {};

// One square side per camera (six core views first), so the lists must have the same length.
function readAtlas(value: unknown, path: string): AtlasRecord {
  const raw = readObject(value, path);
  const cameraIds = readList(raw['cameraIds'], `${path}.cameraIds`, readNonEmptyText);
  const squarePx = readList(raw['squarePx'], `${path}.squarePx`, (item, itemPath) => readCount(item, itemPath, 1));
  if (cameraIds.length === 0) throw new FieldProblem(`${path}.cameraIds`);
  if (squarePx.length !== cameraIds.length) throw new FieldProblem(`${path}.squarePx`);
  return {
    sizePx: readCount(raw['sizePx'], `${path}.sizePx`, 1),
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

// The engine owns the details of a camera or selection; the store only makes sure there is something it can hand back.
function readCamera(value: unknown, path: string): CameraRecord {
  const raw = readObject(value, path);
  readNonEmptyText(raw['id'], `${path}.id`);
  readFractionRect(raw['trimRect'], `${path}.trimRect`);
  readFractionRect(raw['cropRect'], `${path}.cropRect`);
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

function readReturnedImage(value: unknown, path: string): ReturnedImageRecord {
  const raw = readObject(value, path);
  return {
    blobKey: readBlobKey(raw['blobKey'], `${path}.blobKey`),
    sha256: readNonEmptyText(raw['sha256'], `${path}.sha256`),
    width: readCount(raw['width'], `${path}.width`, 1),
    height: readCount(raw['height'], `${path}.height`, 1),
    mime: readNonEmptyText(raw['mime'], `${path}.mime`),
  };
}

// Six numbers; anything outside 0..1 is pulled back in (engine data-model: clamped on load).
function readLayerValues(value: unknown, path: string): LayerValues {
  const raw = readObject(value, path);
  const v = readList(raw['v'], `${path}.v`, readNumber);
  if (v.length !== LAYER_COUNT) throw new FieldProblem(`${path}.v`);
  return { v: v.map((number) => Math.min(1, Math.max(0, number))) };
}

function readBaked(value: unknown, path: string): NonNullable<SavedSetRecord['baked']> {
  const raw = readObject(value, path);
  return { textureKey: readBlobKey(raw['textureKey'], `${path}.textureKey`), sizePx: readCount(raw['sizePx'], `${path}.sizePx`, 1), at: readTimestamp(raw['at'], `${path}.at`) };
}

function readSavedSetRecord(raw: RawRecord): SavedSetRecord {
  const record: SavedSetRecord = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    projectId: readNonEmptyText(raw['projectId'], 'projectId'),
    id: readNonEmptyText(raw['id'], 'id'),
    createdAt: readTimestamp(raw['createdAt'], 'createdAt'),
    prompt: readText(raw['prompt'], 'prompt'),
    provider: readChoice(raw['provider'], 'provider', ['gemini', 'openai'] as const),
    modelId: readText(raw['modelId'], 'modelId'),
    atlas: readAtlas(raw['atlas'], 'atlas'),
    cameras: readList(raw['cameras'], 'cameras', readCamera),
    selection: readSelection(raw['selection'], 'selection'),
    returnedImage: readReturnedImage(raw['returnedImage'], 'returnedImage'),
    layerValues: readLayerValues(raw['layerValues'], 'layerValues'),
    status: readChoice(raw['status'], 'status', ['ready', 'needs-rebake'] as const),
  };
  const enhancedPrompt = readOptional(raw['enhancedPrompt'], (present) => readText(present, 'enhancedPrompt'));
  if (enhancedPrompt !== undefined) record.enhancedPrompt = enhancedPrompt;
  const baked = readOptional(raw['baked'], (present) => readBaked(present, 'baked'));
  if (baked) record.baked = baked;
  // R49: the atlas lists one id and one square side per camera, in the camera order.
  if (record.cameras.length !== record.atlas.cameraIds.length) throw new FieldProblem('cameras');
  return record;
}

// Loads a stored set: upgrades older versions, refuses newer ones and checks its fields, dropping the ones it does not know.
export function migrateSavedSetRecord(raw: unknown): StoreResult<SavedSetRecord> {
  const upgraded = applyMigrationSteps(raw, CURRENT_SCHEMA_VERSION, SET_MIGRATION_STEPS);
  if (!upgraded.ok) return upgraded;
  try {
    return { ok: true, value: readSavedSetRecord(upgraded.value) };
  } catch (problem) {
    if (problem instanceof FieldProblem) return storeFailure('corrupt', problem.message);
    throw problem;
  }
}
