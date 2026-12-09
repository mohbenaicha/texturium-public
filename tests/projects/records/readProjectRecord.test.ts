import { describe, expect, it } from 'vitest';
import { FieldProblem, type RawRecord } from '../../../src/projects/records/fieldReaders';
import { readProjectRecord } from '../../../src/projects/records/readProjectRecord';
import { omit, roundTripped, sampleProjectRecord } from '../projectFixtures';

const rawSample = (): RawRecord => roundTripped(sampleProjectRecord()) as RawRecord;

/** The path the reader names when it refuses the record, or undefined when it reads it. */
function refusedPath(raw: RawRecord): string | undefined {
  try {
    readProjectRecord(raw);
  } catch (error) {
    if (error instanceof FieldProblem) return error.fieldPath;
    throw error;
  }
  return undefined;
}

describe('readProjectRecord', () => {
  it('generate R53 stored generate settings accept the 8K output size', () => {
    const sample = sampleProjectRecord();
    const record = { ...sample, generate: { ...sample.generate!, resolutionKey: '8K' as const } };
    expect(readProjectRecord(roundTripped(record) as RawRecord).generate?.resolutionKey).toBe('8K');
  });

  it('projects R3 a complete stored project reads back equal, with the current schema version', () => {
    expect(readProjectRecord(rawSample())).toEqual(sampleProjectRecord());
  });

  it('projects R3 unknown fields are dropped at every level', () => {
    const raw = rawSample();
    raw['extra'] = 1;
    (raw['mesh'] as RawRecord)['extra'] = 2;
    ((raw['pictures'] as RawRecord[])[0] as RawRecord)['extra'] = 3;
    (raw['generate'] as RawRecord)['extra'] = 4;
    expect(readProjectRecord(raw)).toEqual(sampleProjectRecord());
  });

  it('projects R3 optional parts may be absent: active set, thumbnail and unwrap report stay absent', () => {
    const raw = omit(rawSample(), 'activeSetId', 'thumbnailKey');
    delete (raw['mesh'] as RawRecord)['unwrap'];
    const record = readProjectRecord(raw);
    expect(record).not.toHaveProperty('activeSetId');
    expect(record).not.toHaveProperty('thumbnailKey');
    expect(record.mesh).not.toHaveProperty('unwrap');
  });

  it('textures R17 slots are optional (none stored reads as no overrides); pictures are required', () => {
    const raw = omit(rawSample(), 'slots');
    expect(readProjectRecord(raw).slots).toEqual([]);
    expect(refusedPath(omit(rawSample(), 'pictures'))).toBe('pictures');
  });

  it('projects R3 the stored name is trimmed like a new one', () => {
    const raw = rawSample();
    raw['name'] = '  Padded name  ';
    expect(readProjectRecord(raw).name).toBe('Padded name');
  });

  it('projects R3 a name that is blank or over 120 characters is refused as "name"', () => {
    for (const name of ['   ', '', 'x'.repeat(121), 5]) {
      const raw = rawSample();
      raw['name'] = name;
      expect(refusedPath(raw), String(name).slice(0, 10)).toBe('name');
    }
  });

  it('generate R16 a project saved before the atlas size existed reads as 2K and a stored size is kept', () => {
    const raw = rawSample();
    delete (raw['generate'] as RawRecord)['atlasKey'];
    expect(readProjectRecord(raw).generate.atlasKey).toBe('2K');
    (raw['generate'] as RawRecord)['atlasKey'] = '4K';
    expect(readProjectRecord(raw).generate.atlasKey).toBe('4K');
    (raw['generate'] as RawRecord)['atlasKey'] = '3K';
    expect(refusedPath(raw)).toBe('generate.atlasKey');
  });

  it('generate R5 a quality level this app does not know is kept as stored, an empty one is refused', () => {
    const raw = rawSample();
    (raw['generate'] as RawRecord)['quality'] = 'ultra-hd';
    expect(readProjectRecord(raw).generate.quality).toBe('ultra-hd');
    (raw['generate'] as RawRecord)['quality'] = '';
    expect(refusedPath(raw)).toBe('generate.quality');
  });

  it('projects R3 a wrong or missing value is refused with the path of that value', () => {
    const cases: [string, (raw: RawRecord) => void][] = [
      ['id', (raw) => void (raw['id'] = '')],
      ['createdAt', (raw) => void (raw['createdAt'] = 'not a date')],
      ['updatedAt', (raw) => void delete raw['updatedAt']],
      ['mesh', (raw) => void (raw['mesh'] = [])],
      ['mesh.uvSource', (raw) => void ((raw['mesh'] as RawRecord)['uvSource'] = 'baked')],
      ['mesh.vertexCount', (raw) => void ((raw['mesh'] as RawRecord)['vertexCount'] = -1)],
      ['mesh.unwrap.options.resolution', (raw) => void ((((raw['mesh'] as RawRecord)['unwrap'] as RawRecord)['options'] as RawRecord)['resolution'] = 3000)],
      ['mesh.unwrap.ms', (raw) => void (((raw['mesh'] as RawRecord)['unwrap'] as RawRecord)['ms'] = -5)],
      ['modelBlobKey', (raw) => void (raw['modelBlobKey'] = '../model.glb')],
      ['pictures', (raw) => void (raw['pictures'] = 'none')],
      ['pictures[0].channel', (raw) => void (((raw['pictures'] as RawRecord[])[0] as RawRecord)['channel'] = 'height')],
      ['pictures[0].width', (raw) => void (((raw['pictures'] as RawRecord[])[0] as RawRecord)['width'] = 0)],
      ['pictures[0].origin.setId', (raw) => void ((((raw['pictures'] as RawRecord[])[0] as RawRecord)['origin'] as RawRecord)['setId'] = '')],
      ['generate.provider', (raw) => void ((raw['generate'] as RawRecord)['provider'] = 'claude')],
      ['generate.referenceImages[0].blobKey', (raw) => void ((((raw['generate'] as RawRecord)['referenceImages'] as RawRecord[])[0] as RawRecord)['blobKey'] = '/abs.png')],
      ['setIds[1]', (raw) => void ((raw['setIds'] as unknown[])[1] = 4)],
      ['activeSetId', (raw) => void (raw['activeSetId'] = '')],
      ['thumbnailKey', (raw) => void (raw['thumbnailKey'] = 'a\\b.jpg')],
    ];
    for (const [path, damage] of cases) {
      const raw = rawSample();
      damage(raw);
      expect(refusedPath(raw), path).toBe(path);
    }
  });

  it('projects R3 a null optional field is refused rather than read as absent', () => {
    const raw = rawSample();
    raw['activeSetId'] = null;
    expect(refusedPath(raw)).toBe('activeSetId');
  });

  it('projects R3 the record it returns does not share arrays with the stored one', () => {
    const raw = rawSample();
    const record = readProjectRecord(raw);
    record.setIds.push('extra');
    expect(raw['setIds']).toEqual(['set-1', 'set-2']);
  });
});

describe('readProjectRecord: atlas render (generate R37)', () => {
  it('generate R37 a project saved before the atlas render existed reads as grey, a stored render is kept, another value is refused', () => {
    const raw = rawSample();
    delete (raw['generate'] as RawRecord)['atlasRender'];
    expect(readProjectRecord(raw).generate.atlasRender).toBe('grey');
    (raw['generate'] as RawRecord)['atlasRender'] = 'viewport';
    expect(readProjectRecord(raw).generate.atlasRender).toBe('viewport');
    (raw['generate'] as RawRecord)['atlasRender'] = 'shiny';
    expect(refusedPath(raw)).toBe('generate.atlasRender');
  });
});

describe('readProjectRecord: the wireframe atlas render (generate R37)', () => {
  it('generate R37 a stored wireframe render is kept', () => {
    const raw = rawSample();
    (raw['generate'] as RawRecord)['atlasRender'] = 'wireframe';
    expect(readProjectRecord(raw).generate.atlasRender).toBe('wireframe');
  });
});

describe('readProjectRecord: the depth atlas renders (generate R37)', () => {
  it('generate R37 a stored depth or depth-wireframe render is kept', () => {
    const raw = rawSample();
    for (const render of ['depth', 'depth-wireframe', 'outlines'] as const) { // R37: outlines is kept like the others
      (raw['generate'] as RawRecord)['atlasRender'] = render;
      expect(readProjectRecord(raw).generate.atlasRender).toBe(render);
    }
  });
});

describe('readProjectRecord: the custom generation settings (custom R28)', () => {
  const settings = { provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K', quality: 'low' };
  const plan = { sheets: [{ cameras: [0, 1], settings }], aux: { settings } };

  it('custom R28 a project saved before Custom existed reads as Standard with no plan and no setups', () => {
    const generate = readProjectRecord(rawSample()).generate;
    expect(generate.mode).toBe('standard');
    expect(generate.customPlan).toBeNull();
    expect(generate.customSetups).toEqual([]);
  });

  it('custom R28 the mode, the active plan and the saved setups are kept', () => {
    const raw = rawSample();
    Object.assign(raw['generate'] as RawRecord, { mode: 'custom', customPlan: plan, customSetups: [{ name: 'Mine', plan }] });
    const generate = readProjectRecord(raw).generate;
    expect(generate).toMatchObject({ mode: 'custom', customPlan: plan, customSetups: [{ name: 'Mine', plan }] });
  });

  it('custom R28 a wrong mode or plan is refused with its path', () => {
    const raw = rawSample();
    (raw['generate'] as RawRecord)['mode'] = 'fancy';
    expect(refusedPath(raw)).toBe('generate.mode');
    (raw['generate'] as RawRecord)['mode'] = 'custom';
    (raw['generate'] as RawRecord)['customPlan'] = { sheets: [{ cameras: [9], settings }], aux: null };
    expect(refusedPath(raw)).toBe('generate.customPlan.sheets[0].cameras[0]');
  });
});

describe('readProjectRecord: tile borders (generate R40)', () => {
  it('generate R40 a project saved before the tile borders existed reads as on, a stored true or false is kept, another value is refused', () => {
    const raw = rawSample();
    delete (raw['generate'] as RawRecord)['tileBorder'];
    expect(readProjectRecord(raw).generate.tileBorder).toBe(true);
    (raw['generate'] as RawRecord)['tileBorder'] = false;
    expect(readProjectRecord(raw).generate.tileBorder).toBe(false);
    (raw['generate'] as RawRecord)['tileBorder'] = true;
    expect(readProjectRecord(raw).generate.tileBorder).toBe(true);
    (raw['generate'] as RawRecord)['tileBorder'] = 'yes';
    expect(refusedPath(raw)).toBe('generate.tileBorder');
  });
});
