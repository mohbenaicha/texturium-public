// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KNOWN_MODELS } from '../../../../src/generation/catalog/knownModels';
import { SheetSettingsFields } from '../../../../src/generation/ui/custom/SheetSettingsFields';

afterEach(cleanup);

const catalog = { gemini: [], openai: KNOWN_MODELS.filter((model) => model.provider === 'openai'), openrouter: [] };
const settings = { provider: 'openai' as const, modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K' as const, quality: 'low' as const };

describe('SheetSettingsFields', () => {
  it('custom R55 shows the settings line and builds the selects once it is opened', () => {
    render(<SheetSettingsFields name="Image 2" settings={settings} catalog={catalog} hasKey={{ gemini: false, openai: true, openrouter: false }} maxTextureSize={8192} today="2026-11-02" onChange={vi.fn()} />);
    const line = screen.getByRole('button', { name: 'Image 2 settings' });
    expect(line.textContent).toMatch(/\| 1K \| low$/);
    expect(screen.queryByRole('combobox')).toBeNull();
    fireEvent.click(line);
    for (const field of ['model', 'resolution', 'quality']) expect(screen.getByRole('combobox', { name: `Image 2 ${field}` })).toBeTruthy();
  });
});
