// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SetupOverlayHost } from '../../../src/app/generate/SetupOverlayHost';
import { generateStore } from '../../../src/generation';
import { KNOWN_MODELS } from '../../../src/generation/catalog/knownModels';
import type { LoadedModel } from '../../../src/projection/engine';

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:fake/1');
  URL.revokeObjectURL = vi.fn();
  generateStore.setState({
    mode: 'custom',
    channel: 'albedo',
    customPlan: null,
    customSetups: [],
    notice: null,
    atlasRender: 'grey',
    tileBorder: false,
    catalog: { gemini: KNOWN_MODELS.filter((model) => model.provider === 'gemini'), openai: KNOWN_MODELS.filter((model) => model.provider === 'openai'), openrouter: [] },
    hasKey: { gemini: true, openai: true, openrouter: false },
    maxTextureSize: 8192,
  });
});
afterEach(cleanup);

// The snapshots never arrive: the cards and the presets do not depend on them.
const mountHost = (): void => {
  render(
    <SetupOverlayHost
      viewport={{ renderer: {}, snapshotLook: () => ({}) } as never}
      engineModel={{} as LoadedModel}
      onClose={vi.fn()}
      waitForPaint={() => new Promise<void>(() => undefined)}
    />,
  );
};
const presetNames = (): (string | null)[] => {
  fireEvent.click(screen.getByRole('combobox', { name: 'Layout preset' }));
  return within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent);
};

describe('SetupOverlayHost: the auxiliary sheet by channel (custom R1, mask-generation R17)', () => {
  it('custom R1 R4: Albedo has the auxiliary card; no preset name speaks of auxiliary views', () => {
    mountHost();
    expect(screen.getByRole('group', { name: 'Auxiliary image' })).toBeTruthy();
    expect(presetNames().filter((name) => name?.includes('auxiliary'))).toHaveLength(0);
  });

  it('mask-generation R17: Metal-Roughness has neither', () => {
    generateStore.setState({ channel: 'metal-rough' });
    mountHost();
    expect(screen.queryByRole('group', { name: 'Auxiliary image' })).toBeNull();
    expect(presetNames().filter((name) => name?.includes('auxiliary'))).toHaveLength(0);
  });
});
