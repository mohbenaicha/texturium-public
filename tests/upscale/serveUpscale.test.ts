import { describe, expect, it, vi } from 'vitest';
import { serveUpscale, type UpscaleWorkerScope } from '../../src/upscale/serveUpscale';
import type { UpscaleReply } from '../../src/upscale/upscaleProtocol';
import { TILE_PX } from '../../src/upscale/tileUpscale';

const createCanvas = vi.fn((width: number, height: number) => ({
  getContext: () => ({
    drawImage: vi.fn(),
    getImageData: () => ({ data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: vi.fn(),
  }),
  convertToBlob: async () => new Blob([`${width}x${height}`]),
})) as never;

function createScope(): UpscaleWorkerScope & { replies: UpscaleReply[] } {
  const replies: UpscaleReply[] = [];
  return { replies, onmessage: null, postMessage: (reply) => void replies.push(reply) };
}

const bitmap = () => ({ width: 3, height: 2, close: vi.fn() });
const ImageDataStub = class { constructor(public data: Uint8ClampedArray) {} };
const model = async () => new Float32Array(3 * (TILE_PX * 2) ** 2);

describe('serveUpscale (upscale R6, R7, R9)', () => {
  vi.stubGlobal('ImageData', ImageDataStub);

  it('TestR6_each_image_comes_back_twice_the_size_with_one_model_opened', async () => {
    const scope = createScope();
    const openModel = vi.fn(async () => model);
    serveUpscale(scope, { openModel, createCanvas });
    const first = bitmap();
    await scope.onmessage!({ data: { type: 'image', index: 0, bitmap: first as never } });
    await scope.onmessage!({ data: { type: 'image', index: 1, bitmap: bitmap() as never } });
    const done = scope.replies.filter((reply) => reply.type === 'done');
    expect(done).toMatchObject([{ index: 0, width: 6, height: 4 }, { index: 1, width: 6, height: 4 }]);
    expect(scope.replies).toContainEqual({ type: 'progress', index: 0, fraction: 1 });
    expect(openModel).toHaveBeenCalledOnce();
    expect(first.close).toHaveBeenCalledOnce();
  });

  it('TestR9_a_failure_is_answered_with_its_message', async () => {
    const scope = createScope();
    serveUpscale(scope, { openModel: async () => { throw new Error('no WebGPU'); }, createCanvas });
    const image = bitmap();
    await scope.onmessage!({ data: { type: 'image', index: 0, bitmap: image as never } });
    expect(scope.replies).toEqual([{ type: 'failed', message: 'no WebGPU' }]);
    expect(image.close).toHaveBeenCalledOnce();
  });
});
