import { readFileSync } from 'node:fs';
import { unzipSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ProjectRecord } from '../../../src/projects/records/projectRecords';
import { importProjectZip } from '../../../src/projects/zip/importProjectZip';
import { createTestStore, type TestStore } from '../../projects/store/storeFixtures';
import { streamOf } from '../../projects/zip/zipFixtures';

const ZIP = readFileSync('src/app/data/demo-project/Tutorial-ball.zip');

describe('app/tutorial the bundled tutorial ball (R3, R8)', () => {
  let target: TestStore;
  let project: ProjectRecord;

  beforeAll(async () => {
    target = await createTestStore();
    let ids = 0;
    const imported = await importProjectZip(target.store, streamOf(new Uint8Array(ZIP), 65536), undefined, { newId: () => `demo-${++ids}` });
    if (!imported.ok) throw new Error(imported.error.message);
    const loaded = await target.store.loadProject(imported.value.id);
    if (!loaded.ok) throw new Error(loaded.error.message);
    project = loaded.value;
  });

  it('TestR3_it_holds_an_albedo_set_and_a_mask_set_with_baked_masks', async () => {
    const kinds = await Promise.all(
      project.setIds.map(async (id) => {
        const set = await target.store.loadSet(id);
        return set.ok ? set.value.kind : 'unreadable';
      }),
    );
    expect(kinds.sort()).toEqual(['albedo', 'mask']);
    expect(project.masks).toBeDefined();
    expect(project.slots.map((slot) => slot.channel).sort()).toEqual(['albedo', 'metal', 'normal', 'rough']);
  });

  it('TestR3_its_albedo_set_carries_brush_edits', async () => {
    const albedo = project.pictures.find((picture) => picture.channel === 'albedo')!;
    if (albedo.origin.kind !== 'bake') throw new Error('the albedo picture was not baked from a set');
    const tiles = await target.store.loadBrushTiles(albedo.origin.setId);
    expect(tiles.ok && tiles.value.length).toBeGreaterThan(0);
  });

  it('TestR3_its_normal_map_stores_the_height_it_came_from', () => {
    expect(project.normalRecipes?.map((recipe) => recipe.baseKind)).toEqual(['height']);
  });

  it('TestR8_it_stores_a_setup_plan_and_opens_out_of_custom_mode', () => {
    expect(project.generate.customPlan?.sheets.map((sheet) => sheet.cameras)).toEqual([[0], [2], [1, 3], [4, 5]]);
    expect(project.generate.mode ?? 'standard').toBe('standard');
  });

  it('TestR3_it_is_at_most_3_MB_and_holds_no_key', () => {
    expect(ZIP.byteLength).toBeLessThanOrEqual(3 * 1024 * 1024);
    const records = Object.entries(unzipSync(new Uint8Array(ZIP))).filter(([path]) => path.endsWith('.json'));
    for (const [, bytes] of records) expect(new TextDecoder().decode(bytes)).not.toMatch(/harness-api-key|harness-password|AIza|sk-[A-Za-z0-9]{8}/);
  });
});
