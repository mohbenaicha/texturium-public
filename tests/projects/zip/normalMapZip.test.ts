import { unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { PROJECT_SCHEMA_VERSION } from '../../../src/projects/records/projectRecords';
import { exportProjectZip } from '../../../src/projects/zip/exportProjectZip';
import { importProjectZip } from '../../../src/projects/zip/importProjectZip';
import { blobBytes, bytes, createTestStore, sampleNewProject } from '../store/storeFixtures';
import { collectingSink, streamOf } from './zipFixtures';

const ORIGIN = { kind: 'generate' as const, channel: 'normal' as const, sourcePictureId: 'albedo-1', detail: 3 as const, modelId: 'gpt-image-2.5-sunburst' };

async function exportedNormalProject() {
  const source = await createTestStore();
  const created = await source.store.createProject(sampleNewProject({ generate: { ...sampleNewProject().generate, channel: 'normal', normalDetail: 3 } }));
  if (!created.ok) throw new Error('create failed');
  const saved = await source.store.saveGeneratedPicture(created.value.id, new Blob([bytes(1, 2, 3, 4)]), { channel: 'normal', origin: ORIGIN, width: 512, height: 512 });
  if (!saved.ok) throw new Error('save failed');
  const out = collectingSink();
  await exportProjectZip(source.store, created.value.id, out.sink);
  return { zip: out.bytes(), pictureId: saved.value.id };
}

describe('the normal map in a project zip (normal-map R14)', () => {
  it('normal-map R14 export then import keeps the normal picture, its generate origin, the channel and Detail', async () => {
    const { zip } = await exportedNormalProject();
    const target = await createTestStore();
    const imported = await importProjectZip(target.store, streamOf(zip, 4096), undefined, { newId: (() => { let n = 0; return () => `imp-${++n}`; })() });
    if (!imported.ok) throw new Error(imported.error.message);
    expect(imported.value.generate).toMatchObject({ channel: 'normal', normalDetail: 3 });
    const picture = imported.value.pictures.find((record) => record.channel === 'normal');
    expect(picture).toMatchObject({ width: 512, height: 512, origin: { kind: 'generate', channel: 'normal', detail: 3, modelId: 'gpt-image-2.5-sunburst' } });
    expect(await blobBytes(await target.store.readBlob(imported.value.id, picture!.blobKey))).toEqual([1, 2, 3, 4]);
  });

  it('normal-map R14 a zip written with the next schema version is refused by this reader', async () => {
    const { zip } = await exportedNormalProject();
    const entries = unzipSync(zip);
    const manifest = JSON.parse(new TextDecoder().decode(entries['manifest.json']!)) as Record<string, unknown>;
    expect(manifest['schemaVersion']).toBe(PROJECT_SCHEMA_VERSION);
    const newer = zipSync({ ...entries, 'manifest.json': new TextEncoder().encode(JSON.stringify({ ...manifest, schemaVersion: PROJECT_SCHEMA_VERSION + 1 })) }, { level: 0 });
    const target = await createTestStore();
    const result = await importProjectZip(target.store, streamOf(newer, 4096), undefined, { newId: () => 'x' });
    expect(result).toMatchObject({ ok: false, error: { code: 'schema-too-new' } });
  });
});
