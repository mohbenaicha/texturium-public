// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ImportModelDeps, ImportModelResult } from '../../src/app/importModelFlow';
import { NewProjectButton } from '../../src/app/NewProjectButton';
import { sampleProjectRecord } from '../projects/projectFixtures';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.location.hash = '';
});

const store = { createProject: vi.fn(), requestPersistence: vi.fn(async () => true) };

// A flow that asks for the texture size the way the real one does, and records the answer.
function askingFlow() {
  const answers: (number | null)[] = [];
  const flow = vi.fn(async (_file: unknown, deps: ImportModelDeps): Promise<ImportModelResult> => {
    const size = await deps.chooseTextureSize!();
    answers.push(size);
    return size === null
      ? { ok: false, error: { code: 'cancelled', message: '' } }
      : { ok: true, value: sampleProjectRecord({ id: 'sized' }) };
  });
  return { flow, answers };
}

async function reachSizeStep(flow: ReturnType<typeof askingFlow>['flow']): Promise<void> {
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
  render(<NewProjectButton store={store} importFlow={flow} readMaxTextureSize={() => 16384} />);
  await userEvent.click(screen.getByRole('button', { name: 'New project' }));
  await userEvent.type(screen.getByRole('textbox', { name: 'Project name' }), 'Helmet');
  await userEvent.click(screen.getByRole('button', { name: 'Upload model' }));
  fireEvent.change(screen.getByTestId('model-file-input'), { target: { files: [new File([new Uint8Array(4)], 'h.glb')] } });
  await screen.findByRole('button', { name: 'Create project' });
}

describe('NewProjectButton texture size step (projects R18)', () => {
  it('projects R18 the second step starts at 2K and Create project answers with the chosen size', async () => {
    const { flow, answers } = askingFlow();
    await reachSizeStep(flow);
    const select = screen.getByRole('combobox', { name: 'Texture size' });
    expect(select.textContent).toMatch(/2K/);
    fireEvent.click(select);
    fireEvent.click(screen.getByRole('option', { name: /^8K/ }));
    expect(screen.getByText(/^Risk:/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Create project' }));
    await waitFor(() => expect(window.location.hash).toBe('#/p/sized'));
    expect(answers).toEqual([8192]);
  });

  it('projects R18 Cancel on the second step answers no size and closes without an error', async () => {
    const { flow, answers } = askingFlow();
    await reachSizeStep(flow);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(answers).toEqual([null]));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.location.hash).toBe('');
  });

  it('projects R18 a click outside closes neither step', async () => {
    const { flow, answers } = askingFlow();
    await reachSizeStep(flow);
    fireEvent.pointerDown(document.body);
    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(answers).toEqual([]);
  });

  it('projects R18 a click outside the name step does not close it', async () => {
    render(<NewProjectButton store={store} importFlow={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'New project' }));
    fireEvent.pointerDown(document.body);
    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
