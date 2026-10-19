// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ImportModelResult } from '../../src/app/importModelFlow';
import { NewProjectButton } from '../../src/app/NewProjectButton';
import { sampleProjectRecord } from '../projects/projectFixtures';

afterEach(() => {
  store.requestPersistence.mockClear();
  cleanup();
  window.location.hash = '';
});

const store = { createProject: vi.fn(), requestPersistence: vi.fn(async () => true) };

function pickFile(file: File): void {
  fireEvent.change(screen.getByTestId('model-file-input'), { target: { files: [file] } });
}

describe('NewProjectButton', () => {
  it('projects R9 the picker takes GLB files and the button is labelled New project', () => {
    render(<NewProjectButton store={store} importFlow={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'New project' })).toBeTruthy();
    expect(screen.getByTestId('model-file-input').getAttribute('accept')).toContain('.glb');
  });

  it('projects R9 a picked file is imported and the project opens', async () => {
    const record = sampleProjectRecord({ id: 'new-1' });
    const importFlow = vi.fn(async (): Promise<ImportModelResult> => ({ ok: true, value: record }));
    render(<NewProjectButton store={store} importFlow={importFlow} />);
    const file = new File([new Uint8Array(4)], 'helmet.glb');
    pickFile(file);
    await waitFor(() => expect(window.location.hash).toBe('#/p/new-1'));
    expect(importFlow).toHaveBeenCalledWith(file, expect.objectContaining({ store }));
  });

  it('projects R9 a failed import shows its message and leaves the address alone', async () => {
    const importFlow = vi.fn(async (): Promise<ImportModelResult> => ({ ok: false, error: { code: 'invalid-model', message: 'This is not a GLB file.' } }));
    window.location.hash = '#/';
    render(<NewProjectButton store={store} importFlow={importFlow} />);
    pickFile(new File([new Uint8Array(4)], 'bad.glb'));
    expect((await screen.findByRole('alert')).textContent).toContain('This is not a GLB file.');
    expect(window.location.hash).toBe('#/');
  });

  it('projects R9 an import that finishes after the button is gone does not change the address', async () => {
    let finish: (result: ImportModelResult) => void = () => undefined;
    const importFlow = vi.fn(() => new Promise<ImportModelResult>((resolve) => (finish = resolve)));
    window.location.hash = '#/p/other';
    const { unmount } = render(<NewProjectButton store={store} importFlow={importFlow} />);
    pickFile(new File([new Uint8Array(4)], 'slow.glb'));
    await waitFor(() => expect(importFlow).toHaveBeenCalled());
    unmount();
    finish({ ok: true, value: sampleProjectRecord({ id: 'late' }) });
    await Promise.resolve();
    await Promise.resolve();
    expect(window.location.hash).toBe('#/p/other');
  });

  it('projects R2 a project that was created makes the app ask the browser to keep its storage', async () => {
    const importFlow = vi.fn(async (): Promise<ImportModelResult> => ({ ok: true, value: sampleProjectRecord({ id: 'new-2' }) }));
    render(<NewProjectButton store={store} importFlow={importFlow} />);
    pickFile(new File([new Uint8Array(4)], 'helmet.glb'));
    await waitFor(() => expect(window.location.hash).toBe('#/p/new-2'));
    expect(store.requestPersistence).toHaveBeenCalledTimes(1);
  });

  it('projects R2 a failed import does not ask for persistence', async () => {
    const importFlow = vi.fn(async (): Promise<ImportModelResult> => ({ ok: false, error: { code: 'invalid-model', message: 'This is not a GLB file.' } }));
    render(<NewProjectButton store={store} importFlow={importFlow} />);
    pickFile(new File([new Uint8Array(4)], 'bad.glb'));
    await screen.findByRole('alert');
    expect(store.requestPersistence).not.toHaveBeenCalled();
  });

  it('projects R2 a project created after the button is gone still asks for persistence', async () => {
    let finish: (result: ImportModelResult) => void = () => undefined;
    const importFlow = vi.fn(() => new Promise<ImportModelResult>((resolve) => (finish = resolve)));
    const { unmount } = render(<NewProjectButton store={store} importFlow={importFlow} />);
    pickFile(new File([new Uint8Array(4)], 'slow.glb'));
    await waitFor(() => expect(importFlow).toHaveBeenCalled());
    unmount();
    finish({ ok: true, value: sampleProjectRecord({ id: 'late' }) });
    await waitFor(() => expect(store.requestPersistence).toHaveBeenCalledTimes(1));
  });

  it('projects R9 a later successful pick clears the earlier error', async () => {
    const importFlow = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: { code: 'invalid-model', message: 'Nope.' } })
      .mockResolvedValueOnce({ ok: true, value: sampleProjectRecord({ id: 'ok-1' }) });
    render(<NewProjectButton store={store} importFlow={importFlow} />);
    pickFile(new File([new Uint8Array(4)], 'a.glb'));
    await screen.findByRole('alert');
    pickFile(new File([new Uint8Array(4)], 'b.glb'));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
});
