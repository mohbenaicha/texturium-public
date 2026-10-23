// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TexturePreview } from '../../../src/app/textures/TexturePreview';
import type { ModelTextureRecord } from '../../../src/viewport';

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:cell') as never;
  URL.revokeObjectURL = vi.fn() as never;
});
afterEach(cleanup);

const picture = (patch: Partial<ModelTextureRecord> = {}): ModelTextureRecord => ({ materialName: 'Skin', materialIndex: 0, channel: 'normal', width: 64, height: 32, colorSpace: 'linear', bytes: async () => new Blob(['png']), ...patch });

describe('TexturePreview', () => {
  it('R6 a picture is a button named by its channel and material, captioned with its size, and pressing it reports the open', async () => {
    const onOpen = vi.fn();
    render(<TexturePreview channel="normal" materialName="Skin" info={picture()} onOpen={onOpen} />);
    expect(screen.getByTestId('texture-caption').textContent).toBe('Normal 64 x 32');
    await userEvent.click(screen.getByRole('button', { name: 'Open Normal of Skin' }));
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('R6 a missing channel is captioned "none" and offers nothing to press', () => {
    render(<TexturePreview channel="metal" materialName="Skin" info={undefined} onOpen={vi.fn()} />);
    expect(screen.getByTestId('texture-caption').textContent).toBe('Metal none');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('R6 the decoded picture appears inside the button', async () => {
    const { container } = render(<TexturePreview channel="normal" materialName="Skin" info={picture()} onOpen={vi.fn()} />);
    await waitFor(() => expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:cell'));
  });

  it('R6 a picture that cannot be decoded says "Preview unavailable" but can still be opened', async () => {
    const onOpen = vi.fn();
    render(<TexturePreview channel="normal" materialName="Skin" info={picture({ bytes: async () => Promise.reject(new Error('gone')) })} onOpen={onOpen} />);
    expect(await screen.findByText('Preview unavailable')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Open Normal of Skin' }));
    expect(onOpen).toHaveBeenCalledOnce();
  });
});
