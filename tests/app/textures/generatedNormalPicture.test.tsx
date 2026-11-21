// @vitest-environment jsdom
import { cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { MeshStandardMaterial, NoColorSpace, type Texture } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TexturesTab } from '../../../src/app/textures/TexturesTab';
import { describePictures } from '../../../src/app/textures/describePictures';
import { useAppliedPictures } from '../../../src/app/textures/useAppliedPictures';
import type { PictureRecord, SlotRecord } from '../../../src/projects/records/pictureRecords';
import type { ModelMaterialRecord } from '../../../src/viewport';
import { createNormalLook } from '../../../src/viewport/shadingMaterials';
import { createMapAdjustUniforms } from '../../../src/viewport/mapAdjustUniforms';
import { createMaterialPictures } from '../../../src/viewport/materialPictures';

vi.mock('../../../src/viewport', () => ({ thumbnailOfFile: (read: () => Promise<Blob>) => read }));

beforeEach(() => {
  URL.createObjectURL = (() => 'blob:picture') as never;
  URL.revokeObjectURL = (() => undefined) as never;
});
afterEach(cleanup);

const materials: ModelMaterialRecord[] = [{ index: 0, name: 'Body' }, { index: 1, name: 'Cloth' }];
const at = (minute: number): string => new Date(2026, 10, 20, 10, minute, 0).toISOString();
const made = (id: string, minute: number): PictureRecord => ({
  id,
  channel: 'normal',
  blobKey: `pictures/${id}.png`,
  width: 1024,
  height: 1024,
  createdAt: at(minute),
  origin: { kind: 'generate', channel: 'normal', sourcePictureId: 'albedo-1', detail: 2, modelId: 'gpt-image-2.5-sunburst' },
});
const baked = (id: string): PictureRecord => ({ id, channel: 'albedo', blobKey: `pictures/${id}.png`, width: 1024, height: 1024, createdAt: at(0), origin: { kind: 'bake', setId: 's' } });
const normalSlots = (pictureId: string): SlotRecord[] => materials.map((material) => ({ materialIndex: material.index, materialName: material.name, channel: 'normal' as const, pictureId }));

describe('a generated normal picture in the Materials tab lists (normal-map R10, R13)', () => {
  it('normal-map R13 the normal picture in force is in Active for every material, and the one it replaced is in Previously generated', () => {
    const project = { pictures: [baked('albedo-1'), made('n-old', 5), made('n-new', 20)], slots: normalSlots('n-new') };
    const { active, previous } = describePictures(project, [], materials);
    expect(active.map((group) => group.entries.map((entry) => [entry.channel, entry.source, entry.source === 'generated' ? entry.picture.id : null]))).toEqual([
      [['normal', 'generated', 'n-new']],
      [['normal', 'generated', 'n-new']],
    ]);
    expect(previous.map((picture) => picture.id)).toEqual(['n-old', 'albedo-1']);
  });

  it('normal-map R13 the tab shows it under Active and under Previously generated as a normal picture', () => {
    const store = { readBlob: vi.fn(async () => new Blob(['x'])), applyPicture: vi.fn(), clearSlots: vi.fn(), deletePictures: vi.fn() };
    render(
      <TexturesTab
        store={store as never}
        projectId="p1"
        projectName="Table"
        project={{ pictures: [made('n-old', 5), made('n-new', 20)], slots: normalSlots('n-new') }}
        originals={[]}
        materials={materials}
        unreadable={new Set()}
        lockReason={null}
        refresh={async () => undefined}
        shadingMode="lit"
        onShadingModeChange={() => undefined}
      />,
    );
    const active = screen.getByRole('region', { name: 'Active' });
    const captions = within(active).getAllByTestId('texture-caption').map((caption) => caption.textContent ?? '');
    expect(captions).toHaveLength(2); // one per material
    for (const caption of captions) expect(caption).toMatch(/normal/i);
    expect(active.textContent).not.toMatch(/10:05/);
    fireEvent.click(screen.getByRole('button', { name: 'Previously generated' }));
    expect(screen.getByRole('region', { name: 'Previously generated' }).textContent).toMatch(/Normal 1024 x 1024 - 2026-11-20 10:05/);
  });
});

describe('a generated normal picture in the viewport (normal-map R13)', () => {
  it('normal-map R13 it is read without colour conversion and bound as a linear normal map that the N look shows', async () => {
    const asked: unknown[] = [];
    vi.stubGlobal('createImageBitmap', vi.fn(async (_blob: Blob, options?: unknown) => {
      asked.push(options);
      return { width: 4, height: 4, close: vi.fn() } as unknown as ImageBitmap;
    }));
    try {
      const material = new MeshStandardMaterial();
      const shown = createMaterialPictures([material, new MeshStandardMaterial()], () => undefined);
      const viewport = { setMaterialPicture: (index: number, channel: Parameters<typeof shown.set>[1], picture: Parameters<typeof shown.set>[2]) => shown.set(index, channel, picture) };
      const project = { pictures: [made('n-new', 20)], slots: normalSlots('n-new') };
      renderHook(() => useAppliedPictures({ store: { readBlob: async () => new Blob(['png']) }, projectId: 'p1', project, materials, modelKey: 1, viewport: viewport as never }));
      await waitFor(() => expect(material.normalMap).not.toBeNull());
      expect(asked[0]).toMatchObject({ premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      expect((material.normalMap as Texture).colorSpace).toBe(NoColorSpace);
      const look = createNormalLook(material, createMapAdjustUniforms());
      expect(look.uniforms.uMap!.value).toBe(material.normalMap);
      expect(look.uniforms.uHasMap!.value).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
