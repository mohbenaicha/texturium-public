// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGenerateStore } from '../../../src/generation/generateStore';
import { createRunLogStore } from '../../../src/generation/runLogStore';
import { GeneratePanel } from '../../../src/generation/ui/GeneratePanel';

afterEach(cleanup);

describe('app/tutorial the Generate panel in the tour', () => {
  it('TestR10_the_model_highlight_covers_model_resolution_and_quality', () => {
    const props = { onGenerate: vi.fn(), onGenerateUv: vi.fn(), onCancel: vi.fn(), onRetry: vi.fn(), onPreviewAtlas: vi.fn(async () => ({ ok: true as const, value: new Blob(['atlas']) })) };
    render(<GeneratePanel projectId="p1" store={createGenerateStore()} logStore={createRunLogStore()} today="2026-12-03" {...props} />);
    const highlighted = document.querySelector('[data-tutorial="generate-model"]')!;
    for (const label of ['Model', 'Resolution', 'Quality']) expect(highlighted.textContent).toContain(label);
    expect(screen.getAllByText('Quality')).toHaveLength(1);
  });
});
