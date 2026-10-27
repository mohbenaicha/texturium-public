// @vitest-environment jsdom
import { act, fireEvent, waitFor } from '@testing-library/react';
import { Blob as NodeBlob } from 'node:buffer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startApp } from '../../src/app/startApp';
import { exportProjectZip } from '../../src/projects/zip/exportProjectZip';
import { collectingSink, storeWithFullProject, streamOf } from '../projects/zip/zipFixtures';

let root: HTMLElement;
let stop: (() => void) | undefined;

vi.stubGlobal('Blob', NodeBlob); // jsdom's Blob has no stream(), which the zip export reads files through

beforeEach(() => {
  root = document.createElement('div');
  document.body.append(root);
  window.location.hash = '';
});

afterEach(() => {
  act(() => stop?.());
  stop = undefined;
  root.remove();
});

const cards = (): number => root.querySelectorAll('[data-testid="project-card"]').length;

async function zipOf(source: Awaited<ReturnType<typeof storeWithFullProject>>): Promise<File> {
  const out = collectingSink();
  const exported = await exportProjectZip(source.store, source.projectId, out.sink);
  expect(exported).toEqual({ ok: true, value: { omittedPictures: 0 } });
  const data = out.bytes();
  return Object.assign(new File([data as BlobPart], 'Skarrik helmet.texturelab.zip'), { stream: () => streamOf(data) }); // jsdom's File has no stream()
}

describe('App import', () => {
  it('projects R12 importing a project zip from the list adds a second project to the list and names it', async () => {
    const source = await storeWithFullProject();
    const file = await zipOf(source);
    await act(async () => {
      stop = await startApp(root, { openStore: async () => ({ ok: true, value: source.store }) });
    });
    await waitFor(() => expect(cards()).toBe(1));
    fireEvent.change(root.querySelector('[data-testid="project-zip-input"]')!, { target: { files: [file] } });
    await waitFor(() => expect(cards()).toBe(2));
    expect(root.textContent).toContain('Imported Skarrik helmet.');
  });

  it('projects R12 a file that is not a project shows its reason and adds nothing', async () => {
    const source = await storeWithFullProject();
    const notZip = Object.assign(new File(['hello'], 'notes.zip'), { stream: () => streamOf(new TextEncoder().encode('hello')) });
    await act(async () => {
      stop = await startApp(root, { openStore: async () => ({ ok: true, value: source.store }) });
    });
    await waitFor(() => expect(cards()).toBe(1));
    fireEvent.change(root.querySelector('[data-testid="project-zip-input"]')!, { target: { files: [notZip] } });
    await waitFor(() => expect(root.querySelector('[role="alert"]')).not.toBeNull());
    expect(cards()).toBe(1);
    const stored = await source.store.listProjects();
    expect(stored.ok && stored.value.length).toBe(1);
  });
});
