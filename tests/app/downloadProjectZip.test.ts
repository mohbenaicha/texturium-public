import { unzipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import { downloadProjectZip, type DownloadEnvironment } from '../../src/app/downloadProjectZip';
import { collectingSink, storeWithFullProject } from '../projects/zip/zipFixtures';

async function readBack(blob: Blob): Promise<Record<string, Uint8Array>> {
  return unzipSync(new Uint8Array(await blob.arrayBuffer()));
}

describe('downloadProjectZip', () => {
  it('R2 it writes the zip through the file picker the user used, naming the file after the project', async () => {
    const { store, projectId } = await storeWithFullProject();
    const out = collectingSink();
    const suggested: string[] = [];
    const env: DownloadEnvironment = { showSaveFilePicker: async (options) => (suggested.push(options.suggestedName), { createWritable: async () => out.sink }), saveBlob: vi.fn() };
    expect(await downloadProjectZip(store, { id: projectId, name: 'Skarrik helmet' }, env)).toEqual({ ok: true, value: { omittedPictures: 0 } });
    expect(suggested).toEqual(['Skarrik helmet.texturelab.zip']);
    expect(Object.keys(unzipSync(out.bytes()))[0]).toBe('manifest.json');
    expect(env.saveBlob).not.toHaveBeenCalled();
  });

  it('R2 without a file picker the zip is collected and handed to saveBlob under the same name', async () => {
    const { store, projectId } = await storeWithFullProject();
    const saveBlob = vi.fn<(blob: Blob, fileName: string) => void>();
    expect(await downloadProjectZip(store, { id: projectId, name: 'Skarrik helmet' }, { saveBlob })).toEqual({ ok: true, value: { omittedPictures: 0 } });
    expect(saveBlob).toHaveBeenCalledTimes(1);
    const [blob, fileName] = saveBlob.mock.calls[0]!;
    expect(fileName).toBe('Skarrik helmet.texturelab.zip');
    expect(Object.keys(await readBack(blob))).toContain('project.json');
  });

  it('R2 characters a file name cannot hold are replaced, and an empty name becomes project', async () => {
    const { store, projectId } = await storeWithFullProject();
    const saveBlob = vi.fn<(blob: Blob, fileName: string) => void>();
    await downloadProjectZip(store, { id: projectId, name: 'Orc: helmet/2 <a>' }, { saveBlob });
    await downloadProjectZip(store, { id: projectId, name: '  ' }, { saveBlob });
    expect(saveBlob.mock.calls.map(([, name]) => name)).toEqual(['Orc_ helmet_2 _a_.texturelab.zip', 'project.texturelab.zip']);
  });

  it('R2 cancelling the picker is not a failure and exports nothing', async () => {
    const { store, projectId } = await storeWithFullProject();
    const loadProject = vi.spyOn(store, 'loadProject');
    const env: DownloadEnvironment = { showSaveFilePicker: async () => Promise.reject(new DOMException('cancelled', 'AbortError')), saveBlob: vi.fn() };
    expect(await downloadProjectZip(store, { id: projectId, name: 'x' }, env)).toEqual({ ok: true, value: { omittedPictures: 0 } });
    expect(loadProject).not.toHaveBeenCalled();
    expect(env.saveBlob).not.toHaveBeenCalled();
  });

  it('R2 a picker that fails for another reason gives aborted', async () => {
    const { store, projectId } = await storeWithFullProject();
    const env: DownloadEnvironment = { showSaveFilePicker: async () => Promise.reject(new Error('denied')), saveBlob: vi.fn() };
    expect(await downloadProjectZip(store, { id: projectId, name: 'x' }, env)).toMatchObject({ ok: false, error: { code: 'aborted' } });
  });

  it('R2 an export that fails is returned and nothing is saved', async () => {
    const { store, blobs, projectId } = await storeWithFullProject();
    await blobs.delete(projectId, 'refs/r1.png');
    const saveBlob = vi.fn();
    expect(await downloadProjectZip(store, { id: projectId, name: 'x' }, { saveBlob })).toMatchObject({ ok: false, error: { code: 'not-found' } });
    expect(saveBlob).not.toHaveBeenCalled();
  });
});
