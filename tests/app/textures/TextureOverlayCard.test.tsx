// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TextureOverlayCard } from '../../../src/app/textures/TextureOverlayCard';
import type { ModelTextureRecord } from '../../../src/viewport';

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:large') as never;
  URL.revokeObjectURL = vi.fn() as never;
});
afterEach(cleanup);

const picture = (patch: Partial<ModelTextureRecord> = {}): ModelTextureRecord => ({ materialName: 'Skin', materialIndex: 0, channel: 'rough', width: 512, height: 256, colorSpace: 'linear', bytes: async () => new Blob(['png']), ...patch });

describe('TextureOverlayCard', () => {
  it('R6 the card is titled with material and channel, and gives the size and the colour space', () => {
    render(<TextureOverlayCard info={picture()} onClose={vi.fn()} />);
    const card = screen.getByRole('dialog', { name: 'Skin - Rough' });
    expect(within(card).getByText('Size: 512 x 256')).toBeTruthy();
    expect(within(card).getByText('Colour space: Linear')).toBeTruthy();
  });

  it('R6 the enlarged picture is described by its channel and material once decoded', async () => {
    render(<TextureOverlayCard info={picture()} onClose={vi.fn()} />);
    const image = await screen.findByRole('img', { name: 'Rough of Skin' });
    expect(image.getAttribute('src')).toBe('blob:large');
  });

  it('R6 an sRGB picture says sRGB', () => {
    render(<TextureOverlayCard info={picture({ channel: 'albedo', colorSpace: 'srgb' })} onClose={vi.fn()} />);
    expect(screen.getByText('Colour space: sRGB')).toBeTruthy();
  });

  it('R6 a picture that cannot be decoded says so and the card still closes', async () => {
    const onClose = vi.fn();
    render(<TextureOverlayCard info={picture({ bytes: async () => Promise.reject(new Error('gone')) })} onClose={onClose} />);
    expect(await screen.findByText('Preview unavailable')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('img', { name: 'Rough of Skin' })).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
