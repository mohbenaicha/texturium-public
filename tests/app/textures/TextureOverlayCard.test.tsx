// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TextureOverlayCard } from '../../../src/app/textures/TextureOverlayCard';
import type { PicturePreview } from '../../../src/app/textures/usePicturePreviews';

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:large') as never;
  URL.revokeObjectURL = vi.fn() as never;
});
afterEach(cleanup);

const preview = (patch: Partial<PicturePreview> = {}): PicturePreview => ({ width: 512, height: 256, colorSpace: 'linear', bytes: async () => new Blob(['png']), thumbnail: async () => new Blob(['small']), ...patch });

describe('TextureOverlayCard (textures R5)', () => {
  it('textures R5 the card is titled as given and gives the size and the colour space', () => {
    render(<TextureOverlayCard title="Skin - Rough" preview={preview()} onClose={vi.fn()} />);
    const card = screen.getByRole('dialog', { name: 'Skin - Rough' });
    expect(within(card).getByText('Size: 512 x 256')).toBeTruthy();
    expect(within(card).getByText('Colour space: Linear')).toBeTruthy();
  });

  it('textures R5 the enlarged picture is described by the title once decoded', async () => {
    render(<TextureOverlayCard title="Skin - Rough" preview={preview()} onClose={vi.fn()} />);
    expect((await screen.findByRole('img', { name: 'Skin - Rough' })).getAttribute('src')).toBe('blob:large');
  });

  it('textures R5 the card has Download in its top-right when it is given a download to run', async () => {
    const onDownload = vi.fn();
    render(<TextureOverlayCard title="Skin - Rough" preview={preview()} onDownload={onDownload} onClose={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Download Skin - Rough' }));
    expect(onDownload).toHaveBeenCalledOnce();
    render(<TextureOverlayCard title="Other" preview={preview()} onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Download Other' })).toBeNull();
  });

  it('textures R5 an sRGB picture says sRGB', () => {
    render(<TextureOverlayCard title="albedo - 2026-10-26 10:05" preview={preview({ colorSpace: 'srgb' })} onClose={vi.fn()} />);
    expect(screen.getByText('Colour space: sRGB')).toBeTruthy();
  });

  it('textures R5 the card of a channel picture says which channel it shows and shows that channel\'s preview', async () => {
    const grey = vi.fn(async () => new Blob(['grey']));
    render(<TextureOverlayCard title="Skin - Occlusion" preview={preview({ shows: 'Occlusion: red channel', preview: grey })} onClose={vi.fn()} />);
    expect(screen.getByText('Occlusion: red channel')).toBeTruthy();
    await waitFor(() => expect(grey).toHaveBeenCalled());
  });

  it('textures R5 a picture that cannot be decoded says so and the card still closes', async () => {
    const onClose = vi.fn();
    render(<TextureOverlayCard title="Skin - Rough" preview={preview({ bytes: async () => Promise.reject(new Error('gone')) })} onClose={onClose} />);
    expect(await screen.findByText('Preview unavailable')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('textures R5 Escape and a click outside also ask to close it', async () => {
    const onClose = vi.fn();
    render(<TextureOverlayCard title="Skin - Rough" preview={preview()} onClose={onClose} />);
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    await userEvent.click(document.body);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
