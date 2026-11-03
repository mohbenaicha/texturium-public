import { BoxGeometry, Mesh, MeshStandardMaterial, Scene } from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { describeEntryBlock, type EntryFacts } from '../../src/meshEdit/entryBlock';
import { extensionsLostOnExport } from '../../src/viewport/exportSceneGlb';
import { installNodeFileReader } from '../support/installNodeFileReader';

beforeAll(installNodeFileReader);

const ready: EntryFacts = { modelShown: true, canWrite: true, busy: false, refusal: null, lostExtension: null };

describe('R1 when the Edit mesh button is off', () => {
  it('R1 is on for a shown, editable model in a project this tab holds', () => {
    expect(describeEntryBlock(ready)).toBeNull();
  });

  it('R1 gives the reason of each blocker as the tooltip', () => {
    expect(describeEntryBlock({ ...ready, modelShown: false })).toBe('The model is not shown yet.');
    expect(describeEntryBlock({ ...ready, canWrite: false })).toBe('This project is open in another tab.');
    expect(describeEntryBlock({ ...ready, busy: true })).toBe('Wait for the current task to finish.');
    expect(describeEntryBlock({ ...ready, refusal: 'skinned' })).toBe('This model has a skeleton or morph targets and cannot be edited.');
    expect(describeEntryBlock({ ...ready, refusal: 'morph' })).toBe('This model has a skeleton or morph targets and cannot be edited.');
    expect(describeEntryBlock({ ...ready, refusal: 'too-large' })).toBe('This model is too large to edit.');
    expect(describeEntryBlock({ ...ready, lostExtension: 'KHR_materials_pbrSpecularGlossiness' })).toBe('This model uses KHR_materials_pbrSpecularGlossiness, which cannot be saved after editing.');
  });

  it('R1 a model that is not shown is reported before the other reasons', () => {
    expect(describeEntryBlock({ ...ready, modelShown: false, canWrite: false, busy: true })).toBe('The model is not shown yet.');
  });
});

describe('R1 extensions the exporter cannot keep', () => {
  it('R1 a plain file has none', async () => {
    const scene = new Scene();
    scene.add(new Mesh(new BoxGeometry(), new MeshStandardMaterial()));
    const glb = (await new GLTFExporter().parseAsync(scene, { binary: true })) as ArrayBuffer;
    expect(extensionsLostOnExport(glb)).toEqual([]);
  });

  it('R1 an extension the exporter writes is kept, one it does not know is named', async () => {
    const scene = new Scene();
    const material = new MeshStandardMaterial();
    scene.add(new Mesh(new BoxGeometry(), material));
    const glb = (await new GLTFExporter().parseAsync(scene, { binary: true })) as ArrayBuffer;
    const view = new DataView(glb);
    const length = view.getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, length))) as { extensionsUsed?: string[] };
    json.extensionsUsed = ['KHR_materials_clearcoat', 'KHR_materials_variants'];
    const text = JSON.stringify(json);
    const padded = text + ' '.repeat((4 - (text.length % 4)) % 4);
    const body = new Uint8Array(glb, 20 + length);
    const bytes = new Uint8Array(20 + padded.length + body.length);
    bytes.set(new Uint8Array(glb, 0, 20));
    new DataView(bytes.buffer).setUint32(12, padded.length, true);
    bytes.set(new TextEncoder().encode(padded), 20);
    bytes.set(body, 20 + padded.length);
    expect(extensionsLostOnExport(bytes.buffer)).toEqual(['KHR_materials_variants']);
  });
});
