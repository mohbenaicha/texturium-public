import { vi } from 'vitest';
import type { EnterContext } from '../../../src/app/normal/decideRowEnter';
import { createNormalReauthorSession, type ReauthorSessionPorts } from '../../../src/app/normal/NormalReauthorSession';
import type { ReauthorWorkerLike } from '../../../src/app/normal/ReauthorJobRunner';
import type { PixelPicture, UvMesh } from '../../../src/generation/normal/uprightTypes';
import type { ReauthorJobRequest } from '../../../src/generation/normal/reauthor/handleReauthorJob';
import type { ReauthorParams } from '../../../src/normalRecipe/reauthorParams';
import type { NormalRecipeRecord } from '../../../src/projects/records/normalRecipeRecord';
import type { PictureRecord } from '../../../src/projects/records/pictureRecords';

export const SAVED_PARAMS: ReauthorParams = { slopeDeg: 50, seamRadius: 6, seamFlatten: 80 };
export const PICTURE_ID = 'pic-n1';
export const MESH: UvMesh = { positions: new Float32Array(9), uvs: new Float32Array(6), indices: new Uint32Array([0, 1, 2]) };

/** The pixels a fake job returns: the three params in the first bytes, so a test reads which job a picture came from. */
export const pixelsFor = (params: ReauthorParams): PixelPicture => ({ side: 2, rgba: new Uint8ClampedArray([params.slopeDeg, params.seamRadius * 2, params.seamFlatten, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) });
export const tagOf = (pixels: PixelPicture): [number, number, number] => [pixels.rgba[0]!, pixels.rgba[1]! / 2, pixels.rgba[2]!];

export class FakeWorker implements ReauthorWorkerLike {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  onmessageerror: ((event: unknown) => void) | null = null;
  requests: ReauthorJobRequest[] = [];
  terminated = false;
  postMessage(message: ReauthorJobRequest): void {
    if (this.terminated) throw new Error('posted to a terminated worker');
    this.requests.push(message);
  }
  terminate(): void {
    this.terminated = true;
  }
  /** Answers the last request as the real worker would, with fake pixels. */
  answer(): void {
    const request = this.requests[this.requests.length - 1]!;
    this.onmessage?.({ data: { kind: 'reauthor', jobId: request.jobId, pixels: pixelsFor(request.params) } });
  }
  answerFailed(): void {
    this.onmessage?.({ data: { kind: 'failed', jobId: this.requests[this.requests.length - 1]!.jobId, message: 'boom' } });
  }
  crash(): void {
    this.onerror?.({ message: 'crashed' });
  }
}

type SaveOutcome = 'saved' | 'gone' | 'fail' | 'throw';
interface SaveCall { pictureId: string; params: ReauthorParams; tag: number; base: Blob | undefined }

export interface SessionFixture {
  session: ReturnType<typeof createNormalReauthorSession>;
  workers: FakeWorker[];
  shown: { pictureId: string; params: [number, number, number] }[];
  resyncs: string[];
  notices: string[];
  panelOpen: boolean[];
  saves: SaveCall[];
  reads: string[];
  decodes: number;
  /** The next saves wait here until `settleSaves` is called. */
  holdSaves(): void;
  settleSaves(outcome: SaveOutcome): void;
  saveOutcome: SaveOutcome;
  blobs: Map<string, Blob>;
  context: EnterContext;
  lastWorker(): FakeWorker;
  /** Lets pending promises and zero-delay timers run. */
  settle(): Promise<void>;
}

interface FixtureOptions {
  recipe?: boolean; // a picture with a recipe (params SAVED_PARAMS); default: an adopted picture
  mesh?: UvMesh | null;
  context?: Partial<EnterContext>;
}

/** The session over fakes for every port. Fake timers must be on (vi.useFakeTimers) before this is called. */
export function createSessionFixture(options: FixtureOptions = {}): SessionFixture {
  const picture: PictureRecord = { id: PICTURE_ID, channel: 'normal', blobKey: 'pictures/pic-n1.png', width: 2, height: 2, createdAt: '2026-11-24T10:00:00.000Z', origin: { kind: 'generate', channel: 'normal', sourcePictureId: null, detail: 2, modelId: 'm' } };
  const recipe: NormalRecipeRecord | undefined = options.recipe === true ? { pictureId: PICTURE_ID, baseBlobKey: 'normals/base-1.png', params: SAVED_PARAMS, createdAt: '2026-11-24T10:00:01.000Z' } : undefined;
  const blobs = new Map<string, Blob>([[picture.blobKey, new Blob([new Uint8Array([7])])]]);
  if (recipe !== undefined) blobs.set(recipe.baseBlobKey, new Blob([new Uint8Array([8])]));
  const held: ((outcome: SaveOutcome) => void)[] = [];
  let holding = false;
  const fixture: SessionFixture = {
    session: undefined as never, workers: [], shown: [], resyncs: [], notices: [], panelOpen: [], saves: [], reads: [], decodes: 0, blobs,
    saveOutcome: 'saved',
    context: { modelLoaded: true, projectReadOnly: false, projectionOpen: false, panelOpen: false, generationRunning: false, modelHasUvs: true, pictureSide: 2, pictureFilePresent: true, baseFile: recipe === undefined ? 'no-recipe' : 'present', ...options.context },
    holdSaves: () => void (holding = true),
    settleSaves: (outcome) => {
      holding = false;
      for (const release of held.splice(0)) release(outcome);
    },
    lastWorker: () => fixture.workers[fixture.workers.length - 1]!,
    settle: async () => void (await vi.advanceTimersByTimeAsync(0)),
  };
  const ports: ReauthorSessionPorts = {
    enterContext: () => ({ ...fixture.context, panelOpen: fixture.context.panelOpen }),
    readPicture: (id) => (id === PICTURE_ID ? { picture, recipe } : undefined),
    getMesh: () => (options.mesh === undefined ? MESH : options.mesh),
    store: {
      readBlob: async (key) => {
        fixture.reads.push(key);
        return blobs.get(key) ?? null;
      },
      saveNormalEdit: async (input) => {
        fixture.saves.push({ pictureId: input.pictureId, params: input.params, tag: (await input.png.arrayBuffer().then((buffer) => new Uint8Array(buffer)))[0]!, base: input.base });
        const outcome = holding ? await new Promise<SaveOutcome>((resolve) => held.push(resolve)) : fixture.saveOutcome;
        if (outcome === 'throw') throw new Error('the disk fell over');
        if (outcome === 'fail') return { ok: false, error: { code: 'quota-exceeded', message: 'full' } };
        return { ok: true, value: outcome };
      },
    },
    codec: {
      decodePng: async () => {
        fixture.decodes += 1;
        return pixelsFor({ slopeDeg: 45, seamRadius: 0, seamFlatten: 0 });
      },
      encodePng: async (pixels) => new Blob([new Uint8Array([pixels.rgba[0]!])]),
    },
    viewport: {
      showNormalPixels: (pictureId, pixels) => void fixture.shown.push({ pictureId, params: tagOf(pixels) }),
      resyncNormalPicture: (pictureId) => void fixture.resyncs.push(pictureId),
    },
    createWorker: () => {
      const worker = new FakeWorker();
      fixture.workers.push(worker);
      return worker;
    },
    notify: (message) => void fixture.notices.push(message),
    setPanelOpen: (open) => {
      fixture.panelOpen.push(open);
      fixture.context.panelOpen = open;
    },
  };
  fixture.session = createNormalReauthorSession(ports);
  return fixture;
}
