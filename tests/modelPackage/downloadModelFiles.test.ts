import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { downloadModelFiles } from '../../src/modelPackage/downloadModelFiles';
import type { PackageCache, PackageFile } from '../../src/modelPackage/packageCache';

const body = new Uint8Array([1, 2, 3]);
const file: PackageFile = { id: 'model', url: 'https://huggingface.co/m', bytes: 3, sha256: createHash('sha256').update(body).digest('hex') };
const createCache = (): PackageCache & { put: ReturnType<typeof vi.fn> } => ({ match: async () => undefined, put: vi.fn(async () => undefined) });
const respond = (bytes: Uint8Array) => async () => new Response(bytes as BodyInit);

describe('downloadModelFiles (upscale R3)', () => {
  it('TestR3_a_file_of_the_stated_size_and_hash_is_stored', async () => {
    const cache = createCache();
    const progress = vi.fn();
    await expect(downloadModelFiles({ cache, files: [file], fetchFile: respond(body) }, { onProgress: progress })).resolves.toEqual({ ok: true });
    expect(cache.put).toHaveBeenCalledOnce();
    expect(progress).toHaveBeenLastCalledWith({ loaded: 3, total: 3 });
  });

  it('TestR3_a_wrong_hash_stores_nothing', async () => {
    const cache = createCache();
    await expect(downloadModelFiles({ cache, files: [file], fetchFile: respond(new Uint8Array([9, 9, 9])) }, {})).resolves.toEqual({ ok: false, reason: 'failed' });
    expect(cache.put).not.toHaveBeenCalled();
  });

  it('TestR4_cancel_while_the_last_file_is_stored_is_aborted', async () => {
    const controller = new AbortController();
    const cache: PackageCache = { match: async () => undefined, put: async () => controller.abort() };
    await expect(downloadModelFiles({ cache, files: [file], fetchFile: respond(body) }, { signal: controller.signal })).resolves.toEqual({ ok: false, reason: 'aborted' });
  });

  it('TestR3_a_host_off_the_list_is_never_asked', async () => {
    const fetchFile = vi.fn(respond(body));
    await expect(downloadModelFiles({ cache: createCache(), files: [{ ...file, url: 'https://example.com/m' }], fetchFile }, {})).resolves.toEqual({ ok: false, reason: 'failed' });
    expect(fetchFile).not.toHaveBeenCalled();
  });
});
