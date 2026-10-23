// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MaterialGroup } from '../../../src/app/textures/groupTexturesByMaterial';
import { MaterialSection } from '../../../src/app/textures/MaterialSection';
import type { ModelTextureRecord } from '../../../src/viewport';

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:cell') as never;
  URL.revokeObjectURL = vi.fn() as never;
});
afterEach(cleanup);

const picture = (channel: ModelTextureRecord['channel'], width: number): ModelTextureRecord => ({ materialName: 'Skin', materialIndex: 0, channel, width, height: width, colorSpace: 'srgb', bytes: vi.fn(async () => new Blob(['png'])) });
const group = (): MaterialGroup => ({ materialName: 'Skin', entries: [{ info: picture('metal', 8), index: 4 }, { info: picture('albedo', 64), index: 7 }] });

describe('MaterialSection', () => {
  it('R6 the heading carries the material name and its open state, and asks to change it on press', async () => {
    const onOpenChange = vi.fn();
    render(<MaterialSection group={group()} open={false} onOpenChange={onOpenChange} onOpenTexture={vi.fn()} />);
    const heading = screen.getByRole('button', { name: 'Skin' });
    expect(heading.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(heading);
    expect(onOpenChange).toHaveBeenCalledWith(true);
  });

  it('R6 a closed section shows no pictures and decodes none', () => {
    const material = group();
    render(<MaterialSection group={material} open={false} onOpenChange={vi.fn()} onOpenTexture={vi.fn()} />);
    expect(screen.queryByTestId('texture-caption')).toBeNull();
    material.entries.forEach((entry) => expect(entry.info.bytes).not.toHaveBeenCalled());
  });

  it('R6 an open section lays out Albedo, Normal, Rough, Metal in that order whatever the order of the entries', () => {
    render(<MaterialSection group={group()} open onOpenChange={vi.fn()} onOpenTexture={vi.fn()} />);
    const captions = within(screen.getByRole('region', { name: 'Skin' })).getAllByTestId('texture-caption').map((caption) => caption.textContent);
    expect(captions).toEqual(['Albedo 64 x 64', 'Normal none', 'Rough none', 'Metal 8 x 8']);
  });

  it('R6 pressing a picture reports its position in the model\'s list, not in the section', async () => {
    const onOpenTexture = vi.fn();
    render(<MaterialSection group={group()} open onOpenChange={vi.fn()} onOpenTexture={onOpenTexture} />);
    await userEvent.click(screen.getByRole('button', { name: 'Open Metal of Skin' }));
    expect(onOpenTexture).toHaveBeenCalledWith(4);
    await userEvent.click(screen.getByRole('button', { name: 'Open Albedo of Skin' }));
    expect(onOpenTexture).toHaveBeenLastCalledWith(7);
  });
});
