// One fixed script over every write method of `ProjectStore`, and plain-JSON views of what it leaves stored. The goldens in
// tests/fixtures/projects/ were recorded from it: a change of call order here changes the ids and clock, and so the goldens.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { paletteFor } from '../../../src/materialMasks';
import type { GeneratedPictureInput, ProjectStore } from '../../../src/projects/ProjectStore';
import { referenceBlobKey, referenceOriginalBlobKey } from '../../../src/projects/records/blobKeys';
import { masksBlobKey, type ProjectMasksRecord } from '../../../src/projects/records/projectMasksRecord';
import type { PictureRecord } from '../../../src/projects/records/pictureRecords';
import type { StoreResult } from '../../../src/projects/storeError';
import type { BlobStore } from '../../../src/projects/storage/BlobStore';
import { brushTile, bytes, neutralTile, sampleNewMaskSet, sampleNewProject, sampleNewSet, sampleTwoImageSet } from './storeFixtures';

export const readGolden = (name: string): unknown => JSON.parse(readFileSync(new URL(`../../fixtures/projects/${name}`, import.meta.url), 'utf8'));

const sha256 = (content: Uint8Array): string => createHash('sha256').update(content).digest('hex');

/** The value as plain JSON that still tells an absent field from an undefined one, and shows files and tiles by hash. */
export async function toPlain(value: unknown): Promise<unknown> {
  if (value === undefined) return '<undefined>';
  if (value instanceof Blob) return { blobBytes: Array.from(new Uint8Array(await value.arrayBuffer())).join(',') };
  if (value instanceof Uint16Array) return { halfFloats: value.length, sha256: sha256(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) };
  if (value instanceof Uint8Array) return { bytes: value.length, sha256: sha256(value) };
  if (Array.isArray(value)) return Promise.all(value.map(toPlain));
  if (typeof value !== 'object' || value === null) return value;
  const entries: [string, unknown][] = [];
  for (const [key, item] of Object.entries(value)) entries.push([key, await toPlain(item)]);
  return Object.fromEntries(entries);
}

function must<T>(result: StoreResult<T>): T {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.value;
}

const BODY = { materialIndex: 0, materialName: 'Body' };
const TRIM = { materialIndex: 1, materialName: 'Trim' };
const MESH = (id: string) => ({ id, name: 'helmet', vertexCount: 130, triangleCount: 200, uvSource: 'generated' as const });

const normalInput = (sourcePictureId: string | null): GeneratedPictureInput => ({ channel: 'normal', width: 1024, height: 1024, origin: { kind: 'generate', channel: 'normal', sourcePictureId, detail: 2, modelId: 'gemini-3-pro-image' } });
const mapInput = (channel: 'rough' | 'metal'): GeneratedPictureInput => ({ channel, width: 2048, height: 2048, origin: { kind: 'masks', setId: 'set-m' } });
const PARAMS = { slopeDeg: 60, seamRadius: 8, seamFlatten: 70, sharpness: 0.5 };

export const masksRecordFor = (labelsId: string, overrides: Partial<ProjectMasksRecord> = {}): ProjectMasksRecord => ({
  setId: 'set-m', albedoPictureId: null, size: 1024, labelsBlobKey: masksBlobKey(labelsId), roughPictureId: null, metalPictureId: null, componentIds: ['set-m#0', 'set-m#1'], createdAt: 1,
  core: { source: 'model', palette: paletteFor(2), feather: 1, rows: [0, 1].map((label) => ({ label, name: 'n', description: 'd', location: 'l', defaultMaterial: 'Steel', top3: [], matchKind: 'generic' as const, material: 'Steel', rough: 0.5, metal: 0, height: 0 })) },
  ...overrides,
});

export interface ScriptTarget {
  store: ProjectStore;
  advance(seconds: number): void;
}

/** What the script made: every project id it ever used, and the one that holds one of everything (the zip golden exports it). */
export interface ScriptRecord {
  projectIds: string[];
  fullProjectId: string;
}

/** The project that holds one of everything; the clock moves between the steps so each timestamp shows which step wrote it. */
async function writeFullProject({ store, advance }: ScriptTarget): Promise<string> {
  const step = <T>(result: StoreResult<T>): T => {
    advance(1);
    return must(result);
  };
  const references = [
    { id: 'ref b', blobKey: referenceBlobKey('ref b'), name: 'b.png', width: 8, height: 8, originalBlobKey: referenceOriginalBlobKey('ref b'), originalWidth: 16, originalHeight: 16 },
    { id: 'ref-a', blobKey: referenceBlobKey('ref-a'), name: 'a.png', width: 4, height: 4 },
  ];
  const created = step(await store.createProject(sampleNewProject({ name: '  Full  ', generate: { ...sampleNewProject().generate, referenceImages: references } })));
  const id = created.id;
  for (const [index, key] of [references[0]!.blobKey, references[0]!.originalBlobKey!, references[1]!.blobKey].entries()) step(await store.writeBlob(id, key, bytes(20 + index)));

  // Sets, saved in an order that is not alphabetical; `set-a` is deleted again.
  for (const key of ['sets/set-z/images/0', 'sets/set-z/images/1', 'sets/set-m/images/0', 'sets/set-a/images/0']) step(await store.writeBlob(id, key, bytes(30, key.length)));
  step(await store.saveSet(id, sampleTwoImageSet('set-z')));
  step(await store.saveSet(id, sampleNewMaskSet('set-m')));
  step(await store.saveSet(id, sampleNewSet('set-a')));
  step(await store.saveBrushTiles('set-z', [brushTile(3, 0, 0, 0x4000), brushTile(0, 1, 2, 0x3800), brushTile(0, 0, 0, 0x3400)]));
  step(await store.saveBrushTiles('set-z', [neutralTile(0, 0, 0)]));
  step(await store.saveBrushTiles('set-a', [brushTile(1, 1, 1, 0x3400)]));
  step(await store.markSetsNeedRebake(id));
  step(await store.saveLayerValues('set-z', { v: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6] }));
  step(await store.saveMaxAngle('set-z', 60));
  step(await store.saveMaskMatches('set-m', [0, 1, 2].map((k) => ({ material: `Steel ${k}`, top3: ['Steel'], kind: 'keyword' as const }))));
  step(await store.markSetBaked('set-m', 1024));

  // Pictures of every kind.
  const first: PictureRecord = step(await store.saveBake('set-z', bytes(1), 512));
  const second = step(await store.saveBake('set-z', bytes(2), 1024));
  const heightNormal = step(await store.saveGeneratedPicture(id, bytes(3), normalInput(first.id)));
  const adoptedNormal = step(await store.saveGeneratedPicture(id, bytes(4), normalInput(null)));
  const doomedNormal = step(await store.saveGeneratedPicture(id, bytes(5), normalInput(null)));
  const rough = step(await store.saveGeneratedPicture(id, bytes(6), mapInput('rough')));
  const metal = step(await store.saveGeneratedPicture(id, bytes(7), mapInput('metal')));

  // Masks: first record, a replacing one, then a record-only change; one owned picture is rewritten.
  step(await store.saveMasks(id, masksRecordFor('labels-1'), bytes(40)));
  step(await store.saveMasks(id, masksRecordFor('labels-2'), bytes(41)));
  step(await store.saveMasks(id, masksRecordFor('labels-2', { roughPictureId: rough.id, metalPictureId: metal.id })));
  step(await store.rewriteGeneratedPicture(id, rough.id, bytes(8)));

  // Normal recipes: attached and edited, adopted by an edit, and one that goes with its picture.
  step(await store.attachNormalRecipe(id, { pictureId: heightNormal.id, base: bytes(50), baseKind: 'height', params: PARAMS }));
  step(await store.saveNormalEdit(id, { pictureId: heightNormal.id, png: bytes(9), params: { ...PARAMS, slopeDeg: 30 } }));
  step(await store.saveNormalEdit(id, { pictureId: adoptedNormal.id, png: bytes(10), params: PARAMS, base: bytes(51) }));
  step(await store.attachNormalRecipe(id, { pictureId: doomedNormal.id, base: bytes(52), baseKind: 'normal', params: PARAMS }));

  // Slots.
  step(await store.applyPicture(id, second.id, [BODY]));
  step(await store.clearOverrides(id));
  step(await store.applyPicture(id, first.id, [BODY, TRIM]));
  step(await store.applyPicture(id, heightNormal.id, [BODY, TRIM]));
  step(await store.applyPicture(id, rough.id, [BODY]));
  step(await store.applyPicture(id, metal.id, [BODY]));
  step(await store.clearSlots(id, { slots: [{ materialIndex: 1, channel: 'albedo' }] }));
  step(await store.clearSlots(id, { pictureIds: [metal.id] }));
  step(await store.deletePictures(id, [second.id, doomedNormal.id]));

  // Two mesh edits that keep the UVs; the first edited file is replaced by the second.
  step(await store.writeBlob(id, 'model-edit-1.glb', bytes(60)));
  step(await store.replaceProjectModel(id, { modelBlobKey: 'model-edit-1.glb', mesh: MESH('mesh-2'), slots: 'keep', originalModelBlobKey: 'model.glb' }));
  step(await store.writeBlob(id, 'model-edit-2.glb', bytes(61)));
  step(await store.replaceProjectModel(id, { modelBlobKey: 'model-edit-2.glb', mesh: MESH('mesh-3'), slots: 'keep' }));

  // Settings of the project itself.
  const loaded = must(await store.loadProject(id));
  step(await store.saveProject({ ...loaded, generate: { ...loaded.generate, prompt: 'gold trim' }, activeSetId: 'set-z' }));
  step(await store.renameProject(id, ' Renamed '));
  step(await store.saveThumbnail(id, bytes(255, 216, 255)));

  // Strays, a temporary file and a deleted set.
  for (const key of ['pictures/stray.png', 'masks/stray.png', 'normals/stray.png', 'sets/ghost/images/0', 'temporary.bin']) step(await store.writeBlob(id, key, bytes(70)));
  step(await store.sweepOrphanPictures(id));
  step(await store.sweepOrphanSetFiles(id));
  step(await store.deleteBlob(id, 'temporary.bin'));
  step(await store.deleteSet('set-a'));
  return id;
}

/** A project whose UVs are regenerated after it has masks, a recipe and an applied picture. */
async function writeReunwrappedProject({ store, advance }: ScriptTarget): Promise<string> {
  advance(1);
  const id = must(await store.createProject(sampleNewProject({ name: 'Unwrapped' }))).id;
  const normal = must(await store.saveGeneratedPicture(id, bytes(11), normalInput(null)));
  must(await store.attachNormalRecipe(id, { pictureId: normal.id, base: bytes(53), baseKind: 'normal', params: PARAMS }));
  must(await store.saveMasks(id, masksRecordFor('labels-3'), bytes(42)));
  must(await store.applyPicture(id, normal.id, [BODY]));
  must(await store.writeBlob(id, 'model-new.glb', bytes(62)));
  advance(1);
  must(await store.replaceProjectModel(id, { modelBlobKey: 'model-new.glb', mesh: MESH('mesh-4') }));
  return id;
}

/** A project that is deleted again, with a set, tiles and a thumbnail to remove. */
async function writeDeletedProject({ store }: ScriptTarget): Promise<string> {
  const id = must(await store.createProject(sampleNewProject({ name: 'Doomed' }))).id;
  must(await store.writeBlob(id, 'sets/set-d/images/0', bytes(80)));
  must(await store.saveSet(id, sampleNewSet('set-d')));
  must(await store.saveBrushTiles('set-d', [brushTile(0, 0, 0, 0x3400)]));
  must(await store.saveThumbnail(id, bytes(1)));
  must(await store.deleteProjects([id]));
  return id;
}

async function writeRestoredProject({ store, advance }: ScriptTarget): Promise<string> {
  advance(1);
  const stamp = '2026-10-01T00:00:00.000Z';
  const project = {
    schemaVersion: 7, id: 'restored', name: 'Restored', createdAt: stamp, updatedAt: stamp, mesh: MESH('mesh-5'), modelBlobKey: 'model.glb',
    pictures: [], slots: [], generate: sampleNewProject().generate, setIds: ['set-r'], thumbnailKey: 'thumbnail.jpg',
  };
  must(await store.restoreProject({ project, sets: [{ ...sampleNewSet('set-r'), schemaVersion: 2, projectId: 'restored' }], tiles: [{ ...brushTile(2, 3, 4, 0x3400), setId: 'set-r' }, { ...neutralTile(0, 0, 0), setId: 'set-r' }] }));
  return project.id;
}

export async function runStoredFormatScript(target: ScriptTarget): Promise<ScriptRecord> {
  const full = await writeFullProject(target);
  const reunwrapped = await writeReunwrappedProject(target);
  const deleted = await writeDeletedProject(target);
  const restored = await writeRestoredProject(target);
  must(await target.store.saveAppSettings({ lastOpenProjectId: full, panels: { leftPx: 300, rightPx: null }, maskOverlayOpacity: 0.25 }));
  return { projectIds: [full, reunwrapped, deleted, restored], fullProjectId: full };
}

/** Every file left in storage, per project id the script used (a deleted project must show none). */
export async function dumpFiles(blobs: BlobStore, projectIds: readonly string[]): Promise<Record<string, Record<string, string>>> {
  const dump: Record<string, Record<string, string>> = {};
  for (const projectId of projectIds) {
    const files: Record<string, string> = {};
    for (const key of await blobs.list(projectId)) files[key] = Array.from(new Uint8Array(await (await blobs.get(projectId, key))!.arrayBuffer())).join(',');
    dump[projectId] = files;
  }
  return dump;
}
