import { vi } from 'vitest';
import type { NormalRunDeps, NormalRunInputs } from '../../../src/app/generate/runNormalGenerate';
import type { GenerateRequest, PixelPicture, UvMesh } from '../../../src/generation';
import { handleNormalWork } from '../../../src/generation/normal/handleNormalWork';
import type { ReauthorParams } from '../../../src/normalRecipe/reauthorParams';
import type { PictureRecord, SlotRecord } from '../../../src/projects/records/pictureRecords';
import { resolved } from '../../keys/fakeResolveKey';
import { quadMesh, solidPicture } from '../../generation/normal/meshFixtures';

export const png = (name: string): Blob => new Blob([name], { type: 'image/png' });

export const SOURCE_SIDE = 128;

export const SOURCE: PictureRecord = {
  id: 'albedo-1',
  channel: 'albedo',
  blobKey: 'pictures/albedo-1.png',
  width: SOURCE_SIDE,
  height: SOURCE_SIDE,
  createdAt: '2026-11-20T10:00:00.000Z',
  origin: { kind: 'bake', setId: 'set-1' },
};

export const MATERIALS = [
  { materialIndex: 0, materialName: 'Body' },
  { materialIndex: 1, materialName: 'Trim' },
];

export const ONE_QUAD: UvMesh = quadMesh({ centre: [0.5, 0.5], half: 0.25, turnDeg: 30 });
// twenty islands that all want the whole sheet: they cannot fit it even at the smallest scale (normal-map R17)
export const TOO_MANY: UvMesh = (() => {
  const quads = Array.from({ length: 20 }, (_, k) => quadMesh({ centre: [0.5, 0.5], half: 0.5, at: k }));
  const positions = new Float32Array(quads.flatMap((q) => [...q.positions]));
  const uvs = new Float32Array(quads.flatMap((q) => [...q.uvs]));
  const indices = new Uint32Array(quads.flatMap((q, k) => [...q.indices].map((i) => i + k * 4)));
  return { positions, uvs, indices };
})();

const slotsFor = (pictureId: string): SlotRecord[] => MATERIALS.map((material) => ({ ...material, channel: 'albedo' as const, pictureId }));

export function makeInputs(over: Partial<NormalRunInputs> = {}): NormalRunInputs {
  return {
    projectId: 'p1',
    detail: 2,
    provider: 'openai',
    modelId: 'gpt-image-2.5-sunburst',
    resolutionKey: '1K',
    sizePx: 1024,
    quality: 'low',
    canvases: { kind: 'list', byResolution: { '1K': [{ width: 1536, height: 1024 }, { width: 1024, height: 1024 }] } },
    materials: MATERIALS,
    ...over,
  };
}

interface SetupOptions {
  source?: PictureRecord | null; // null: no albedo is in force
  sourceBlob?: Blob | null;
  baked?: boolean; // false: the albedo picture is all black
  mesh?: UvMesh | null; // null: the model has no UVs
  answer?: 'ok' | 'provider-error' | 'wait';
  returnedSize?: { width: number; height: number } | 'unreadable';
  keyed?: boolean;
  unlock?: 'ok' | 'cancelled';
  applyFails?: boolean;
  saveFails?: boolean;
  prepare?: 'ok' | 'wait';
  finish?: 'ok' | 'wait' | 'crash';
  reauthor?: 'ok' | 'wait' | 'crash';
  attachFails?: boolean; // the recipe cannot be stored (normal-reauthor R17)
  deleteFails?: boolean; // and the clean-up of the picture fails too
  signal?: AbortSignal;
}

const abortWhen = (signal: AbortSignal): Promise<never> =>
  new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
  });

// A fake provider, project store, key source, image check and island work, with every call recorded. The pixel codec is faked by name: the albedo blob decodes to a lit
// (or black) picture, the returned blob to a flat grey height map, and each encoded picture is a blob named "encoded-<n>" in the order they were encoded (sheet, then normals).
export function setupNormalRun(options: SetupOptions = {}) {
  const { source = SOURCE, sourceBlob = png('source-albedo'), baked = true, mesh = ONE_QUAD, answer = 'ok', returnedSize = { width: 1024, height: 1024 }, keyed = true, unlock = 'ok', applyFails = false, saveFails = false, prepare = 'ok', finish = 'ok', reauthor = 'ok', attachFails = false, deleteFails = false } = options;
  const requests: GenerateRequest[] = [];
  let release: (() => void) | null = null;
  const generate = vi.fn(async (request: GenerateRequest) => {
    requests.push(request);
    if (answer === 'provider-error') return { ok: false as const, error: { category: 'rate-limit' as const, retryable: true, message: 'Too many requests.', retryAfterMs: 1000 } };
    if (answer === 'wait') await new Promise<void>((resolve) => (release = resolve));
    return { ok: true as const, value: { blob: png('returned-height'), mimeType: 'image/png' } };
  });
  const project = { pictures: source === null ? [] : [source], slots: source === null ? [] : slotsFor(source.id) };
  const saveGeneratedPicture = vi.fn(async (_projectId: string, _png: Blob, input: { width: number; height: number }) =>
    saveFails
      ? { ok: false as const, error: { code: 'storage-unavailable' as const, message: 'The disk is not available.' } }
      : { ok: true as const, value: { id: 'normal-1', channel: 'normal' as const, blobKey: 'pictures/normal-1.png', width: input.width, height: input.height, createdAt: '2026-11-20T11:00:00.000Z', origin: { kind: 'generate' as const, channel: 'normal' as const, sourcePictureId: 'x', detail: 2 as const, modelId: 'm' } } },
  );
  const applyPicture = vi.fn(async () => (applyFails ? { ok: false as const, error: { code: 'storage-unavailable' as const, message: 'The disk is not available.' } } : { ok: true as const, value: undefined }));
  const attachNormalRecipe = vi.fn(async (_projectId: string, input: { pictureId: string; base: Blob; params: unknown }) =>
    attachFails ? { ok: false as const, error: { code: 'quota-exceeded' as const, message: 'The disk is full.' } } : { ok: true as const, value: { pictureId: input.pictureId, baseBlobKey: 'normals/base.png', params: input.params, createdAt: '2026-11-20T11:00:01.000Z' } },
  );
  const deletePictures = vi.fn(async (_projectId: string, ids: string[]) =>
    deleteFails ? { ok: false as const, error: { code: 'storage-unavailable' as const, message: 'The disk is not available.' }, deleted: 0 } : { ok: true as const, value: { deleted: ids.length } },
  );
  const validateReturned = vi.fn(async () => {
    if (returnedSize === 'unreadable') return { ok: false as const, error: { code: 'internal' as const, message: 'The returned file is not a readable image.' } };
    const { width, height } = returnedSize;
    const longest = Math.max(width, height);
    if (Math.abs(width - height) / longest > 0.01) return { ok: false as const, error: { code: 'aspect-mismatch' as const, message: `The returned image is ${width}x${height}, but the atlas that was sent is square.` } };
    return { ok: true as const, value: { blobKey: 'k', sha256: 'abc', width, height, mime: 'image/png' } };
  });

  const signal = options.signal ?? new AbortController().signal;
  const decodes: { name: string; side: number }[] = [];
  const decodePicture = vi.fn(async (blob: Blob, side: number): Promise<PixelPicture> => {
    const name = await blob.text();
    decodes.push({ name, side });
    if (name === 'returned-height') return { side, rgba: new Uint8ClampedArray(side * side * 4).fill(128) };
    return solidPicture(side, baked ? [200, 100, 50] : [0, 0, 0]);
  });
  let encoded = 0;
  const encodePicture = vi.fn(async () => png(`encoded-${(encoded += 1)}`));
  const prepared: { source: PixelPicture; mesh: UvMesh }[] = [];
  const work = {
    prepare: vi.fn(async (sourcePicture: PixelPicture, meshIn: UvMesh, workSignal: AbortSignal) => {
      prepared.push({ source: sourcePicture, mesh: meshIn });
      if (prepare === 'wait') await abortWhen(workSignal);
      const response = handleNormalWork({ kind: 'prepare', source: sourcePicture, mesh: meshIn });
      if (response.kind !== 'prepare') throw new Error('unexpected');
      return response.result;
    }),
    finish: vi.fn(async (height: PixelPicture, sheet: Parameters<NormalRunDeps['pixels']['work']['finish']>[1], workSignal: AbortSignal) => {
      if (finish === 'wait') await abortWhen(workSignal);
      if (finish === 'crash') throw new Error('out of memory');
      const response = handleNormalWork({ kind: 'finish', height, sheet });
      if (response.kind !== 'finish') throw new Error('unexpected');
      return response.normals;
    }),
    reauthor: vi.fn(async (base: PixelPicture, meshIn: UvMesh, params: ReauthorParams, workSignal: AbortSignal) => {
      if (reauthor === 'wait') await abortWhen(workSignal);
      if (reauthor === 'crash') throw new Error('out of memory');
      const response = handleNormalWork({ kind: 'reauthor', base, mesh: meshIn, params });
      if (response.kind !== 'reauthor') throw new Error('unexpected');
      return response.pixels;
    }),
  };

  const reports: [string, number][] = [];
  const returned: Blob[] = [];
  const sent: Blob[] = [];
  const made: Blob[] = [];
  const deps: NormalRunDeps = {
    store: {
      loadProject: vi.fn(async () => ({ ok: true as const, value: project as never })),
      readBlob: vi.fn(async () => sourceBlob),
      saveGeneratedPicture: saveGeneratedPicture as never,
      applyPicture: applyPicture as never,
      attachNormalRecipe: attachNormalRecipe as never,
      deletePictures: deletePictures as never,
    },
    keys: {
      ensureUnlocked: vi.fn(async () => (unlock === 'ok' ? ({ ok: true as const, value: undefined }) : ({ ok: false as const, error: { code: 'password-cancelled' as const, message: 'The password prompt was cancelled.' } }))),
      resolveKey: vi.fn(async () => resolved(keyed ? 'secret' : null)),
    },
    createImageGenerator: () => ({ generate }),
    engine: { validateReturned: validateReturned as never },
    pixels: { readMesh: () => mesh, work, decodePicture, encodePicture },
    signal,
    report: (step, fraction) => reports.push([step, fraction]),
    onSourceRead: (blob) => sent.push(blob),
    onImageReturned: (image) => returned.push(image.blob),
    onNormalMade: (blob) => made.push(blob),
  };
  return { deps, requests, generate, saveGeneratedPicture, applyPicture, attachNormalRecipe, deletePictures, validateReturned, reports, returned, sent, made, decodes, decodePicture, encodePicture, work, prepared, release: () => release?.() };
}
