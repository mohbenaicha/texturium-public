// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ImportModelResult } from '../../src/app/importModelFlow';
import { NewProjectButton } from '../../src/app/NewProjectButton';
import { sampleProjectRecord } from '../projects/projectFixtures';

afterEach(() => {
  store.requestPersistence.mockClear();
  cleanup();
  vi.restoreAllMocks();
  window.location.hash = '';
});

const store = { createProject: vi.fn(), requestPersistence: vi.fn(async () => true) };

function pickFile(file: File): void {
  fireEvent.change(screen.getByTestId('model-file-input'), { target: { files: [file] } });
}

/** Opens the dialog, types a name and presses Upload model; the file browser itself is a spy. */
async function nameAndUpload(name = 'My orc'): Promise<void> {
  await userEvent.click(screen.getByRole('button', { name: 'New project' }));
  await userEvent.type(screen.getByRole('textbox', { name: 'Project name' }), name);
  await userEvent.click(screen.getByRole('button', { name: 'Upload model' }));
}

const goodFlow = (id: string) => vi.fn(async (): Promise<ImportModelResult> => ({ ok: true, value: sampleProjectRecord({ id }) }));
const badFlow = (message: string) => vi.fn(async (): Promise<ImportModelResult> => ({ ok: false, error: { code: 'invalid-model', message } }));

describe('NewProjectButton', () => {
  it('projects R9 the button is labelled New project, the picker takes GLB files, and nothing opens a file browser yet', async () => {
    const browser = vi.spyOn(HTMLInputElement.prototype, 'click');
    render(<NewProjectButton store={store} importFlow={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'New project' })).toBeTruthy();
    expect(screen.getByTestId('model-file-input').getAttribute('accept')).toContain('.glb');
    await userEvent.click(screen.getByRole('button', { name: 'New project' }));
    expect(browser).not.toHaveBeenCalled();
  });

  it('projects R9 New project asks for a name first: an empty focused field with a placeholder, Cancel and a disabled Upload model', async () => {
    render(<NewProjectButton store={store} importFlow={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'New project' }));
    const dialog = screen.getByRole('dialog', { name: 'New project' });
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Project name' });
    expect(dialog.contains(field)).toBe(true);
    expect(field.value).toBe('');
    expect(field.placeholder).toBe('Project name');
    expect(document.activeElement).toBe(field);
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Upload model' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('projects R9 Upload model stays disabled for a blank name and a name over 120 characters, which shows its message', async () => {
    render(<NewProjectButton store={store} importFlow={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'New project' }));
    const field = screen.getByRole('textbox', { name: 'Project name' });
    const upload = screen.getByRole<HTMLButtonElement>('button', { name: 'Upload model' });
    await userEvent.type(field, '   ');
    expect(upload.disabled).toBe(true);
    await userEvent.clear(field);
    fireEvent.change(field, { target: { value: 'x'.repeat(121) } });
    expect(upload.disabled).toBe(true);
    expect(screen.getByText('Enter a name of 1 to 120 characters.')).toBeTruthy();
    fireEvent.change(field, { target: { value: 'x'.repeat(120) } });
    expect(upload.disabled).toBe(false);
  });

  it('projects R9 Upload model opens the file browser, and so does Enter in the name field', async () => {
    const browser = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    render(<NewProjectButton store={store} importFlow={vi.fn()} />);
    await nameAndUpload('Helmet');
    expect(browser).toHaveBeenCalledTimes(1);
    expect(browser.mock.instances[0]).toBe(screen.getByTestId('model-file-input'));
    await userEvent.type(screen.getByRole('textbox', { name: 'Project name' }), '{Enter}');
    expect(browser).toHaveBeenCalledTimes(2);
  });

  it('projects R9 Enter does nothing while the name is not valid', async () => {
    const browser = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    render(<NewProjectButton store={store} importFlow={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'New project' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Project name' }), '{Enter}');
    expect(browser).not.toHaveBeenCalled();
  });

  it('projects R9 a closed file browser changes nothing: the dialog stays as it was and nothing is created', async () => {
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    const importFlow = vi.fn();
    render(<NewProjectButton store={store} importFlow={importFlow} />);
    await nameAndUpload('Helmet');
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Project name' }).value).toBe('Helmet');
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(importFlow).not.toHaveBeenCalled();
  });

  it('projects R9 a picked file is imported under the typed (trimmed) name and the project opens', async () => {
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    const importFlow = goodFlow('new-1');
    render(<NewProjectButton store={store} importFlow={importFlow} />);
    await nameAndUpload('  My orc  ');
    const file = new File([new Uint8Array(4)], 'helmet.glb');
    pickFile(file);
    await waitFor(() => expect(window.location.hash).toBe('#/p/new-1'));
    expect(importFlow).toHaveBeenCalledWith(file, expect.objectContaining({ store, name: 'My orc' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('projects R9 Cancel and Escape create nothing and close the dialog', async () => {
    const importFlow = vi.fn();
    render(<NewProjectButton store={store} importFlow={importFlow} />);
    await userEvent.click(screen.getByRole('button', { name: 'New project' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Project name' }), 'Helmet');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'New project' }));
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Project name' }).value).toBe(''); // a new dialog starts empty
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(importFlow).not.toHaveBeenCalled();
  });

  it('projects R9 a failed import shows its message in the dialog, keeps the name and leaves the address alone', async () => {
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    window.location.hash = '#/projects';
    render(<NewProjectButton store={store} importFlow={badFlow('This is not a GLB file.')} />);
    await nameAndUpload('Helmet');
    pickFile(new File([new Uint8Array(4)], 'bad.glb'));
    expect((await screen.findByRole('alert')).textContent).toContain('This is not a GLB file.');
    expect(window.location.hash).toBe('#/projects');
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Project name' }).value).toBe('Helmet');
    expect((screen.getByRole('button', { name: 'Upload model' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('projects R9 while the model is read the dialog says so and cannot be closed', async () => {
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    let finish: (result: ImportModelResult) => void = () => undefined;
    const importFlow = vi.fn(() => new Promise<ImportModelResult>((resolve) => (finish = resolve)));
    render(<NewProjectButton store={store} importFlow={importFlow} />);
    await nameAndUpload('Helmet');
    pickFile(new File([new Uint8Array(4)], 'slow.glb'));
    expect(await screen.findByText('Reading the model')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeTruthy();
    finish({ ok: true, value: sampleProjectRecord({ id: 'done' }) });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('projects R9 an import that finishes after the button is gone does not change the address', async () => {
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    let finish: (result: ImportModelResult) => void = () => undefined;
    const importFlow = vi.fn(() => new Promise<ImportModelResult>((resolve) => (finish = resolve)));
    window.location.hash = '#/p/other';
    const { unmount } = render(<NewProjectButton store={store} importFlow={importFlow} />);
    await nameAndUpload('Helmet');
    pickFile(new File([new Uint8Array(4)], 'slow.glb'));
    await waitFor(() => expect(importFlow).toHaveBeenCalled());
    unmount();
    finish({ ok: true, value: sampleProjectRecord({ id: 'late' }) });
    await Promise.resolve();
    await Promise.resolve();
    expect(window.location.hash).toBe('#/p/other');
  });

  it('projects R2 a project that was created makes the app ask the browser to keep its storage', async () => {
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    render(<NewProjectButton store={store} importFlow={goodFlow('new-2')} />);
    await nameAndUpload('Helmet');
    pickFile(new File([new Uint8Array(4)], 'helmet.glb'));
    await waitFor(() => expect(window.location.hash).toBe('#/p/new-2'));
    expect(store.requestPersistence).toHaveBeenCalledTimes(1);
  });

  it('projects R2 a failed import does not ask for persistence', async () => {
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    render(<NewProjectButton store={store} importFlow={badFlow('This is not a GLB file.')} />);
    await nameAndUpload('Helmet');
    pickFile(new File([new Uint8Array(4)], 'bad.glb'));
    await screen.findByRole('alert');
    expect(store.requestPersistence).not.toHaveBeenCalled();
  });

  it('projects R2 a project created after the button is gone still asks for persistence', async () => {
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    let finish: (result: ImportModelResult) => void = () => undefined;
    const importFlow = vi.fn(() => new Promise<ImportModelResult>((resolve) => (finish = resolve)));
    const { unmount } = render(<NewProjectButton store={store} importFlow={importFlow} />);
    await nameAndUpload('Helmet');
    pickFile(new File([new Uint8Array(4)], 'slow.glb'));
    await waitFor(() => expect(importFlow).toHaveBeenCalled());
    unmount();
    finish({ ok: true, value: sampleProjectRecord({ id: 'late' }) });
    await waitFor(() => expect(store.requestPersistence).toHaveBeenCalledTimes(1));
  });

  it('projects R9 a later successful pick clears the earlier error', async () => {
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    const importFlow = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: { code: 'invalid-model', message: 'Nope.' } })
      .mockResolvedValueOnce({ ok: true, value: sampleProjectRecord({ id: 'ok-1' }) });
    render(<NewProjectButton store={store} importFlow={importFlow} />);
    await nameAndUpload('Helmet');
    pickFile(new File([new Uint8Array(4)], 'a.glb'));
    await screen.findByRole('alert');
    pickFile(new File([new Uint8Array(4)], 'b.glb'));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('projects R14 a large button (the empty state) is still the same New project button', () => {
    render(<NewProjectButton store={store} importFlow={vi.fn()} large />);
    expect(screen.getByRole('button', { name: 'New project' })).toBeTruthy();
  });
});
