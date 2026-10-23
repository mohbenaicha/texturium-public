// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TexturesTab } from '../../src/app/textures/TexturesTab';
import type { ModelTextureRecord } from '../../src/viewport';

let urlCount = 0;
const createObjectURL = vi.fn(() => `blob:picture-${++urlCount}`);
const revokeObjectURL = vi.fn();

beforeEach(() => {
  urlCount = 0;
  materialIndexByName.clear();
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
  URL.createObjectURL = createObjectURL as never;
  URL.revokeObjectURL = revokeObjectURL as never;
});
afterEach(cleanup);

// Pictures given the same name are the same material unless an index is passed.
const materialIndexByName = new Map<string, number>();
function texture(materialName: string, channel: ModelTextureRecord['channel'], width = 64, height = 32, colorSpace = 'srgb', materialIndex?: number): ModelTextureRecord & { bytes: ReturnType<typeof vi.fn> } {
  if (!materialIndexByName.has(materialName)) materialIndexByName.set(materialName, materialIndexByName.size);
  return { materialName, materialIndex: materialIndex ?? materialIndexByName.get(materialName)!, channel, width, height, colorSpace, bytes: vi.fn(async () => new Blob(['png'])) };
}

const noop = (): void => undefined;
const tab = (textures: ModelTextureRecord[] | null, extra: Partial<Parameters<typeof TexturesTab>[0]> = {}) =>
  render(<TexturesTab textures={textures} openIndex={null} onOpen={noop} onClose={noop} {...extra} />);

describe('Textures tab', () => {
  it('R6 with no model shown it says so, and a model without pictures says that', () => {
    const { rerender } = tab(null);
    expect(screen.getByText('No model loaded.')).toBeTruthy();
    rerender(<TexturesTab textures={[]} openIndex={null} onOpen={noop} onClose={noop} />);
    expect(screen.getByText('This model has no textures.')).toBeTruthy();
  });

  it('R6 each material is its own section; the first is open and the others are closed', () => {
    tab([texture('Skin', 'albedo'), texture('Metal', 'albedo'), texture('Metal', 'normal')]);
    expect(screen.getByRole('button', { name: 'Skin' }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'Metal' }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.getAllByRole('button', { name: /^(Skin|Metal)$/ })).toHaveLength(2);
  });

  it('R6 an open section shows Albedo, Normal, Rough and Metal in that order with their sizes, and "none" for a missing picture', () => {
    tab([texture('Skin', 'metal', 8, 8), texture('Skin', 'albedo', 64, 32), texture('Skin', 'rough', 16, 16)]);
    const region = screen.getByRole('region', { name: 'Skin' });
    const captions = within(region).getAllByTestId('texture-caption').map((caption) => caption.textContent);
    expect(captions).toEqual(['Albedo 64 x 32', 'Normal none', 'Rough 16 x 16', 'Metal 8 x 8']);
  });

  it('R6 two materials that share a name are still two sections, also when their pictures are of different channels', () => {
    tab([texture('Skin', 'albedo', 64, 32, 'srgb', 100), texture('Skin', 'albedo', 64, 32, 'srgb', 101)]);
    expect(screen.getAllByRole('button', { name: 'Skin' })).toHaveLength(2);
    cleanup();
    tab([texture('Skin', 'albedo', 64, 32, 'srgb', 200), texture('Skin', 'normal', 64, 32, 'srgb', 201)]);
    expect(screen.getAllByRole('button', { name: 'Skin' })).toHaveLength(2);
  });

  it('R6 opening and closing a section toggles it from the keyboard too', async () => {
    tab([texture('Skin', 'albedo'), texture('Metal', 'albedo')]);
    screen.getByRole('button', { name: 'Metal' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('region', { name: 'Metal' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Skin' }));
    expect(screen.queryByRole('region', { name: 'Skin' })).toBeNull();
  });

  it('R6 a closed section decodes nothing, and an opened one decodes only its own pictures', async () => {
    const skin = texture('Skin', 'albedo');
    const metal = texture('Metal', 'albedo');
    const metalNormal = texture('Metal', 'normal');
    tab([skin, metal, metalNormal]);
    await waitFor(() => expect(skin.bytes).toHaveBeenCalledTimes(1));
    expect(metal.bytes).not.toHaveBeenCalled();
    expect(metalNormal.bytes).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Metal' }));
    await waitFor(() => expect(metalNormal.bytes).toHaveBeenCalledTimes(1));
    expect(metal.bytes).toHaveBeenCalledTimes(1);
    expect(skin.bytes).toHaveBeenCalledTimes(1);
  });

  it('R6 a decoded picture is shown, and its address is released when the section closes', async () => {
    const { container } = tab([texture('Skin', 'albedo')]);
    await waitFor(() => expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:picture-1'));
    await userEvent.click(screen.getByRole('button', { name: 'Skin' }));
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:picture-1');
  });

  it('R6 a picture that cannot be decoded says so instead of throwing', async () => {
    const broken = texture('Skin', 'albedo');
    broken.bytes.mockRejectedValue(new Error('gone'));
    tab([broken]);
    expect(await screen.findByText('Preview unavailable')).toBeTruthy();
  });

  it('R6 a picture finishing after its section closed leaves no address behind', async () => {
    let finish: (blob: Blob) => void = noop;
    const slow = texture('Skin', 'albedo');
    slow.bytes.mockReturnValue(new Promise<Blob>((resolve) => (finish = resolve)));
    tab([slow]);
    await userEvent.click(screen.getByRole('button', { name: 'Skin' }));
    finish(new Blob(['png']));
    await Promise.resolve();
    await Promise.resolve();
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it('R6 clicking a preview reports which picture in the list it is', async () => {
    const onOpen = vi.fn();
    tab([texture('Skin', 'albedo'), texture('Metal', 'albedo'), texture('Metal', 'normal')], { onOpen });
    await userEvent.click(screen.getByRole('button', { name: 'Open Albedo of Skin' }));
    expect(onOpen).toHaveBeenCalledWith(0);
    await userEvent.click(screen.getByRole('button', { name: 'Metal' }));
    await userEvent.click(screen.getByRole('button', { name: 'Open Normal of Metal' }));
    expect(onOpen).toHaveBeenLastCalledWith(2);
  });
});

describe('Texture overlay card', () => {
  it('R6 no card is shown until a picture is chosen', () => {
    tab([texture('Skin', 'albedo')]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('R6 the card names the material and channel, shows the picture, its size and its colour space', async () => {
    tab([texture('Skin', 'albedo', 64, 32, 'srgb')], { openIndex: 0 });
    const card = screen.getByRole('dialog', { name: 'Skin - Albedo' });
    expect(within(card).getByText('Size: 64 x 32')).toBeTruthy();
    expect(within(card).getByText('Colour space: sRGB')).toBeTruthy();
    await waitFor(() => expect(within(card).getByRole('img', { name: 'Albedo of Skin' }).getAttribute('src')).toMatch(/^blob:/));
  });

  it('R6 any colour space other than sRGB is called Linear', () => {
    tab([texture('Skin', 'normal', 4, 4, 'srgb-linear')], { openIndex: 0 });
    expect(screen.getByText('Colour space: Linear')).toBeTruthy();
  });

  it('R6 the Close button, Escape and a click outside all ask to close it', async () => {
    const onClose = vi.fn();
    tab([texture('Skin', 'albedo')], { openIndex: 0, onClose });
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
    await userEvent.click(document.body);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('R6 an index that is not in the list shows no card', () => {
    tab([texture('Skin', 'albedo')], { openIndex: 5 });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
