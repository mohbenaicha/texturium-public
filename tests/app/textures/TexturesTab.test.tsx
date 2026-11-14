// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TexturesTab } from '../../../src/app/textures/TexturesTab';
import { openTooltipTextOf } from '../../support/tooltipDescription';
import type { PictureRecord, SlotRecord } from '../../../src/projects/records/pictureRecords';
import type { ModelMaterialRecord, ModelTextureRecord } from '../../../src/viewport';

vi.mock('../../../src/viewport', () => ({ thumbnailOfFile: (read: () => Promise<Blob>) => read }));
const saved: { blob: Blob; name: string }[] = [];
vi.mock('../../../src/shell/saveBlobAsFile', () => ({ saveBlobAsFile: (blob: Blob, name: string) => void saved.push({ blob, name }) }));

let urls = 0;
beforeEach(() => {
  urls = 0;
  saved.length = 0;
  URL.createObjectURL = (() => `blob:picture-${++urls}`) as never;
  URL.revokeObjectURL = (() => undefined) as never;
});
afterEach(cleanup);

const materials: ModelMaterialRecord[] = [{ index: 0, name: 'Body' }, { index: 1, name: 'Cloth' }];
const original = (materialIndex: number, channel: ModelTextureRecord['channel'], width = 64, height = 32): ModelTextureRecord => ({
  materialName: materials[materialIndex]!.name, materialIndex, channel, width, height, colorSpace: channel === 'albedo' ? 'srgb' : 'srgb-linear',
  bytes: vi.fn(async () => new Blob([`${materials[materialIndex]!.name}-${channel}-full`])),
  thumbnail: vi.fn(async () => new Blob(['small'])),
  ...(channel === 'rough' ? { preview: vi.fn(async () => new Blob(['grey'])) } : {}),
});
const madeAt = (minute: number): string => new Date(2026, 9, 26, 10, minute, 0).toISOString();
const picture = (id: string, minute: number, channel: PictureRecord['channel'] = 'albedo'): PictureRecord => ({ id, channel, blobKey: `pictures/${id}.png`, width: 512, height: 256, createdAt: madeAt(minute), origin: { kind: 'bake', setId: 's' } });
const slot = (materialIndex: number, pictureId: string): SlotRecord => ({ materialIndex, materialName: materials[materialIndex]!.name, channel: 'albedo', pictureId });

const originals = (): ModelTextureRecord[] => [original(0, 'albedo'), original(0, 'normal'), original(0, 'rough', 16, 16), original(0, 'occlusion', 4, 4), original(1, 'albedo')];

function setup(options: { pictures?: PictureRecord[]; slots?: SlotRecord[]; originals?: ModelTextureRecord[] | null; lockReason?: string | null; unreadable?: string[]; store?: Record<string, unknown> } = {}) {
  const store = {
    readBlob: vi.fn(async (_projectId: string, key: string) => new Blob([key])),
    applyPicture: vi.fn(async () => ({ ok: true as const, value: undefined })),
    clearSlots: vi.fn(async () => ({ ok: true as const, value: undefined })),
    deletePictures: vi.fn(async (_id: string, ids: string[]) => ({ ok: true as const, value: { deleted: ids.length } })),
    ...options.store,
  };
  const refresh = vi.fn(async () => undefined);
  const noModel = options.originals === null;
  const view = render(
    <TexturesTab
      store={store as never}
      projectId="p1"
      projectName="Table"
      project={noModel ? null : { pictures: options.pictures ?? [], slots: options.slots ?? [] }}
      originals={noModel ? null : (options.originals ?? originals())}
      materials={noModel ? null : materials}
      unreadable={new Set(options.unreadable ?? [])}
      lockReason={options.lockReason ?? null}
      refresh={refresh}
      shadingMode="lit"
      onShadingModeChange={() => undefined}
    />,
  );
  return { ...view, store, refresh };
}

const withBake = { pictures: [picture('new', 30), picture('old', 10)], slots: [slot(0, 'new'), slot(1, 'new')] };
const section = (name: string): HTMLElement => screen.getByRole('region', { name });

describe('Materials tab sections (textures R1-R4)', () => {
  it('textures R1 the sections are Active, Previously generated, then one Original section per material with pictures; only Active starts open', () => {
    setup(withBake);
    const headings = screen.getAllByRole('button').map((button) => button.querySelector('.ui-disclosure__title')?.textContent ?? button.textContent).filter((text) => /^(Active|Previously generated|Original )/.test(text ?? ''));
    expect(headings).toEqual(['Active', 'Previously generated', 'Original Body', 'Original Cloth']);
    expect(screen.getByRole('button', { name: 'Active' }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'Previously generated' }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('button', { name: 'Original Body' }).getAttribute('aria-expanded')).toBe('false');
  });

  it('textures R1 a material with no original picture has no Original section', () => {
    setup({ ...withBake, originals: [original(0, 'albedo')] });
    expect(screen.queryByRole('button', { name: 'Original Cloth' })).toBeNull();
  });

  it('textures R1 a section keeps its pictures when closed and opened again', async () => {
    setup(withBake);
    const before = within(section('Active')).getAllByTestId('texture-caption').length;
    await userEvent.click(screen.getByRole('button', { name: 'Active' }));
    await userEvent.click(screen.getByRole('button', { name: 'Active' }));
    expect(within(section('Active')).getAllByTestId('texture-caption')).toHaveLength(before);
  });

  it('textures R2 the Active heading is in the active colour and Previously generated in the previous colour', () => {
    setup(withBake);
    expect(screen.getByRole('button', { name: 'Active' }).getAttribute('data-tone')).toBe('active');
    expect(screen.getByRole('button', { name: 'Previously generated' }).getAttribute('data-tone')).toBe('previous');
  });

  it('textures R2 Active has a group per material with its pictures in the order albedo, normal, rough, metal, each with size and where it comes from; a shared generated picture appears under each material', () => {
    setup(withBake);
    const active = section('Active');
    const groups = within(active).getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);
    expect(groups).toEqual(['Body', 'Cloth']);
    const captions = within(active).getAllByTestId('texture-caption').map((caption) => caption.textContent);
    expect(captions).toEqual(['Albedo 512 x 256 - 2026-10-26 10:30', 'Normal 64 x 32 - Original', 'Rough 16 x 16 - Original', 'Albedo 512 x 256 - 2026-10-26 10:30']);
  });

  it('textures R2 a model with no picture in force says so', () => {
    setup({ originals: [] });
    expect(within(section('Active')).getByText('This model has no textures.')).toBeTruthy();
  });

  it('textures R2 with no model shown the tab says so, and still has the shading control', () => {
    setup({ originals: null });
    expect(within(section('Active')).getByText('No model loaded.')).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Shading mode' })).toBeTruthy();
  });

  it('textures R3 Previously generated lists the pictures no slot shows, newest first, with channel, size and date', async () => {
    setup({ pictures: [picture('a', 10), picture('b', 40), picture('c', 20)], slots: [slot(0, 'c'), slot(1, 'c')] });
    await userEvent.click(screen.getByRole('button', { name: 'Previously generated' }));
    const captions = within(section('Previously generated')).getAllByTestId('texture-caption').map((caption) => caption.textContent);
    expect(captions).toEqual(['Albedo 512 x 256 - 2026-10-26 10:40', 'Albedo 512 x 256 - 2026-10-26 10:10']);
  });

  it('textures R3 an empty list says to bake a projection', async () => {
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Previously generated' }));
    expect(within(section('Previously generated')).getByText('Nothing generated yet. Bake a projection.')).toBeTruthy();
  });

  it('textures R4 an Original section shows the model file\'s pictures with Apply on albedo, normal, rough and metal and none on occlusion, Download on every picture and no Delete', async () => {
    setup(withBake);
    await userEvent.click(screen.getByRole('button', { name: 'Original Body' }));
    const body = section('Original Body');
    expect(within(body).getAllByTestId('texture-caption').map((caption) => caption.textContent)).toEqual(['Albedo 64 x 32', 'Normal 64 x 32', 'Rough 16 x 16', 'Occlusion 4 x 4']);
    expect(within(body).getByRole('button', { name: 'Apply Body albedo' })).toBeTruthy();
    expect(within(body).getByRole('button', { name: 'Apply Body rough' })).toBeTruthy();
    expect(within(body).queryByRole('button', { name: /Apply Body occlusion/ })).toBeNull();
    for (const name of ['albedo', 'normal', 'rough', 'occlusion']) expect(within(body).getByRole('button', { name: `Download Body ${name}` })).toBeTruthy();
    expect(within(body).queryByRole('button', { name: /^Delete/ })).toBeNull();
  });

  it('textures R4 the grid shows the thumbnail only: neither the whole picture nor the channel preview is made for it', async () => {
    const files = originals();
    setup({ ...withBake, originals: files });
    await userEvent.click(screen.getByRole('button', { name: 'Original Body' }));
    await waitFor(() => expect(files[0]!.thumbnail).toHaveBeenCalled());
    expect(files[0]!.bytes).not.toHaveBeenCalled();
    expect(files[2]!.preview).not.toHaveBeenCalled();
  });
});

describe('Materials tab pictures (textures R5-R9)', () => {
  it('textures R5 a click on a generated picture opens the card named "<channel> - <date and time>" with its size and colour space', async () => {
    setup(withBake);
    await userEvent.click(within(section('Active')).getAllByRole('button', { name: 'Open albedo - 2026-10-26 10:30' })[0]!);
    const card = screen.getByRole('dialog', { name: 'albedo - 2026-10-26 10:30' });
    expect(within(card).getByText('Size: 512 x 256')).toBeTruthy();
    expect(within(card).getByText('Colour space: sRGB')).toBeTruthy();
    await userEvent.click(within(card).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('textures R5 a click on an original picture opens its card', async () => {
    setup(withBake);
    await userEvent.click(within(section('Active')).getByRole('button', { name: 'Open Body normal' }));
    expect(screen.getByRole('dialog', { name: 'Body - Normal' })).toBeTruthy();
  });

  it('textures R6 each picture of Active has Apply, Download and Delete named for the picture; a generated one in Active is removed, not deleted', () => {
    setup(withBake);
    const active = section('Active');
    expect(within(active).getAllByRole('button', { name: 'Apply albedo - 2026-10-26 10:30' })).toHaveLength(2);
    expect(within(active).getAllByRole('button', { name: 'Download albedo - 2026-10-26 10:30' })).toHaveLength(2);
    expect(within(active).getAllByRole('button', { name: 'Remove albedo - 2026-10-26 10:30 from the model' })).toHaveLength(2);
    expect(within(active).getByRole('button', { name: 'Apply Body normal' })).toBeTruthy();
    expect(within(active).getByRole('button', { name: 'Download Body normal' })).toBeTruthy();
    expect(within(active).getByRole('button', { name: 'Delete Body normal' })).toBeTruthy();
  });

  it('textures R7 Apply on a generated picture applies it to every material and then refreshes the record', async () => {
    const { store, refresh } = setup(withBake);
    await userEvent.click(screen.getByRole('button', { name: 'Previously generated' }));
    await userEvent.click(within(section('Previously generated')).getByRole('button', { name: 'Apply albedo - 2026-10-26 10:10' }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(store.applyPicture).toHaveBeenCalledWith('p1', 'old', [{ materialIndex: 0, materialName: 'Body' }, { materialIndex: 1, materialName: 'Cloth' }]);
  });

  it('textures R7 Apply is disabled for a picture already in force in every slot it would set', () => {
    setup(withBake);
    for (const button of within(section('Active')).getAllByRole('button', { name: 'Apply albedo - 2026-10-26 10:30' })) expect((button as HTMLButtonElement).disabled).toBe(true);
    expect((within(section('Active')).getByRole('button', { name: 'Apply Body normal' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('textures R7 Apply on a picture in force in only some slots is enabled', () => {
    setup({ pictures: [picture('new', 30)], slots: [slot(0, 'new')] });
    expect((within(section('Active')).getByRole('button', { name: 'Apply albedo - 2026-10-26 10:30' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('textures R7 Apply on an original picture puts that one slot back to the model\'s own picture', async () => {
    const { store } = setup(withBake);
    await userEvent.click(screen.getByRole('button', { name: 'Original Cloth' }));
    await userEvent.click(within(section('Original Cloth')).getByRole('button', { name: 'Apply Cloth albedo' }));
    expect(store.clearSlots).toHaveBeenCalledWith('p1', { slots: [{ materialIndex: 1, channel: 'albedo' }] });
  });

  it('textures R7 Apply on an original picture that is already in force is disabled', async () => {
    setup(withBake);
    await userEvent.click(screen.getByRole('button', { name: 'Original Body' }));
    expect((within(section('Original Body')).getByRole('button', { name: 'Apply Body normal' }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(section('Original Body')).getByRole('button', { name: 'Apply Body albedo' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('textures R8 Download of a generated picture saves its PNG as <channel>-<yyyy-mm-dd-hhmmss>.png', async () => {
    setup(withBake);
    await userEvent.click(within(section('Active')).getAllByRole('button', { name: 'Download albedo - 2026-10-26 10:30' })[0]!);
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.name).toBe('albedo-2026-10-26-103000.png');
    expect(await saved[0]!.blob.text()).toBe('pictures/new.png');
  });

  it('textures R8 Download of an original roughness picture saves the grey channel picture under <material>-<channel>.png', async () => {
    setup(withBake);
    await userEvent.click(within(section('Active')).getByRole('button', { name: 'Download Body rough' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.name).toBe('Body-rough.png');
    expect(await saved[0]!.blob.text()).toBe('grey');
  });

  it('textures R8 Download in an Original section saves the same <material>-<channel>.png, the grey picture for roughness', async () => {
    setup(withBake);
    await userEvent.click(screen.getByRole('button', { name: 'Original Body' }));
    await userEvent.click(within(section('Original Body')).getByRole('button', { name: 'Download Body rough' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.name).toBe('Body-rough.png');
    expect(await saved[0]!.blob.text()).toBe('grey');
    await userEvent.click(within(section('Original Body')).getByRole('button', { name: 'Download Body occlusion' }));
    await waitFor(() => expect(saved).toHaveLength(2));
    expect(saved[1]!.name).toBe('Body-occlusion.png');
  });

  it('textures R5 the viewer of a picture has Download in its top-right and saves the same file as the picture\'s own button', async () => {
    setup(withBake);
    await userEvent.click(within(section('Active')).getAllByRole('button', { name: 'Open albedo - 2026-10-26 10:30' })[0]!);
    const card = screen.getByRole('dialog', { name: 'albedo - 2026-10-26 10:30' });
    await userEvent.click(within(card).getByRole('button', { name: 'Download albedo - 2026-10-26 10:30' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.name).toBe('albedo-2026-10-26-103000.png');
  });

  it('textures R6 a picture\'s caption is inside its frame over the picture (shown on hover), not a line under it, and carries its full text as a tooltip', () => {
    setup(withBake);
    const captions = within(section('Active')).getAllByTestId('texture-caption');
    expect(captions.length).toBeGreaterThan(0);
    for (const caption of captions) {
      expect(caption.closest('.textures-tab__frame')).not.toBeNull();
      expect(caption.getAttribute('title')).toBeNull();
      expect(openTooltipTextOf(caption)).toBe(caption.textContent);
    }
  });

  it('textures R9 Delete on an original picture in Active is disabled: it is part of the model', () => {
    setup(withBake);
    const button = within(section('Active')).getByRole('button', { name: 'Delete Body normal' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-description')).toBe('Part of the model.');
  });

  it('textures R9 Remove on a generated picture in Active takes it off every slot with no question and erases nothing', async () => {
    const { store } = setup(withBake);
    await userEvent.click(within(section('Active')).getAllByRole('button', { name: 'Remove albedo - 2026-10-26 10:30 from the model' })[0]!);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(store.clearSlots).toHaveBeenCalledWith('p1', { pictureIds: ['new'] });
    expect(store.deletePictures).not.toHaveBeenCalled();
  });

  it('textures R9 Delete in Previously generated asks first, with Cancel focused, and deletes only after the answer', async () => {
    const { store } = setup(withBake);
    await userEvent.click(screen.getByRole('button', { name: 'Previously generated' }));
    await userEvent.click(within(section('Previously generated')).getByRole('button', { name: 'Delete albedo - 2026-10-26 10:10' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete this picture?' });
    expect(within(dialog).getByText(/cannot be undone/)).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(store.deletePictures).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(store.deletePictures).toHaveBeenCalledWith('p1', ['old']));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('textures R9 Cancel in the question deletes nothing', async () => {
    const { store } = setup(withBake);
    await userEvent.click(screen.getByRole('button', { name: 'Previously generated' }));
    await userEvent.click(within(section('Previously generated')).getByRole('button', { name: 'Delete albedo - 2026-10-26 10:10' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(store.deletePictures).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('Materials tab section buttons (textures R10, R11)', () => {
  it('textures R10 Download all in Active saves one zip named <project>-active.zip with each picture once, named as in R8', async () => {
    setup(withBake);
    await userEvent.click(screen.getByRole('button', { name: 'Download all active pictures' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.name).toBe('Table-active.zip');
    const names = Object.keys(unzipSync(new Uint8Array(await saved[0]!.blob.arrayBuffer()))).sort();
    expect(names).toEqual(['Body-normal.png', 'Body-rough.png', 'albedo-2026-10-26-103000.png'].sort());
  });

  it('textures R10 Delete all in Active clears every override with no question, and is disabled while no override exists', async () => {
    const { store, unmount } = setup(withBake);
    await userEvent.click(screen.getByRole('button', { name: 'Delete all active pictures' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(store.clearSlots).toHaveBeenCalledWith('p1', 'all');
    unmount();
    setup();
    expect((screen.getByRole('button', { name: 'Delete all active pictures' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('textures R11 Download all in Previously generated saves <project>-previous.zip', async () => {
    setup(withBake);
    await userEvent.click(screen.getByRole('button', { name: 'Download all previously generated pictures' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.name).toBe('Table-previous.zip');
    expect(Object.keys(unzipSync(new Uint8Array(await saved[0]!.blob.arrayBuffer())))).toEqual(['albedo-2026-10-26-101000.png']);
  });

  it('textures R11 Delete all in Previously generated asks with the count, then deletes every listed picture', async () => {
    const { store } = setup({ pictures: [picture('a', 10), picture('b', 20), picture('c', 30)], slots: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Delete all previously generated pictures' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete 3 pictures?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(store.deletePictures).toHaveBeenCalledWith('p1', ['c', 'b', 'a']));
  });

  it('textures R11 both buttons of Previously generated are disabled while the list is empty', () => {
    setup();
    expect((screen.getByRole('button', { name: 'Download all previously generated pictures' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Delete all previously generated pictures' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('textures R11 a Delete all where some pictures cannot be deleted says "Deleted k of m." with the reason, and the rest stay', async () => {
    const deletePictures = vi.fn(async () => ({ ok: false as const, error: { code: 'aborted' as const, message: 'The storage is busy.' }, deleted: 1 }));
    setup({ pictures: [picture('a', 10), picture('b', 20)], slots: [], store: { deletePictures } });
    await userEvent.click(screen.getByRole('button', { name: 'Delete all previously generated pictures' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Deleted 1 of 2. The storage is busy.')).toBeTruthy();
  });
});

describe('Materials tab limits (textures R13, R18)', () => {
  it('textures R13 a generated picture that could not be shown says "This picture could not be read."', () => {
    setup({ ...withBake, unreadable: ['new'] });
    expect(within(section('Active')).getAllByText('This picture could not be read.')).toHaveLength(2);
  });

  it('textures R18 while locked every change is disabled with the reason, and Download and Download all stay on', async () => {
    const reason = 'This project is open in another tab.';
    setup({ ...withBake, lockReason: reason });
    await userEvent.click(screen.getByRole('button', { name: 'Previously generated' }));
    await userEvent.click(screen.getByRole('button', { name: 'Original Body' }));
    const disabled = (name: string, within_: HTMLElement): HTMLButtonElement => within(within_).getByRole('button', { name }) as HTMLButtonElement;
    const previous = section('Previously generated');
    for (const name of ['Apply albedo - 2026-10-26 10:10', 'Delete albedo - 2026-10-26 10:10']) {
      expect(disabled(name, previous).disabled).toBe(true);
      expect(disabled(name, previous).getAttribute('aria-description')).toBe(reason);
    }
    expect(disabled('Download albedo - 2026-10-26 10:10', previous).disabled).toBe(false);
    expect(disabled('Apply Body albedo', section('Original Body')).disabled).toBe(true);
    expect((within(section('Active')).getAllByRole('button', { name: 'Remove albedo - 2026-10-26 10:30 from the model' })[0] as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Delete all active pictures' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Delete all previously generated pictures' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Download all active pictures' }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('button', { name: 'Download all previously generated pictures' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('textures R20 a generated picture is read for its thumbnail only when its section is opened, and not for the sections that stay closed', async () => {
    const { store } = setup({ pictures: [picture('a', 10)], slots: [] });
    expect(store.readBlob).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Previously generated' }));
    await waitFor(() => expect(store.readBlob).toHaveBeenCalledWith('p1', 'pictures/a.png'));
    expect(store.readBlob).toHaveBeenCalledTimes(1);
  });

  it('textures R20 a picture that arrives in a section opened once and closed again is read when the section is opened, not before', async () => {
    const { store, rerender, refresh } = setup({ pictures: [picture('a', 10)], slots: [] });
    const toggle = (): Promise<void> => userEvent.click(screen.getByRole('button', { name: 'Previously generated' }));
    await toggle();
    await waitFor(() => expect(store.readBlob).toHaveBeenCalledTimes(1));
    await toggle(); // closed again; its body stays mounted
    rerender(
      <TexturesTab store={store as never} projectId="p1" projectName="Table" project={{ pictures: [picture('b', 20), picture('a', 10)], slots: [] }} originals={originals()} materials={materials} unreadable={new Set()} lockReason={null} refresh={refresh} shadingMode="lit" onShadingModeChange={() => undefined} />,
    );
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(store.readBlob).toHaveBeenCalledTimes(1);
    await toggle();
    await waitFor(() => expect(store.readBlob).toHaveBeenCalledWith('p1', 'pictures/b.png'));
    expect(store.readBlob).toHaveBeenCalledTimes(2); // a was kept, not read again
  });
});
