// Engine R68: brings the brush tiles a release wrote back from the GPU into the CPU copy without stalling the main thread: one
// layer's rectangle at a time is copied asynchronously and cut into tiles in short slices. Jobs run in order. A tile needed
// before its copy arrived (a stroke asks for it, or the state is exported) is taken from that copy at once, and the late copy
// then leaves it alone. When the tiles cannot be had, what is left is dropped and the oldest job is told (R70).
import type { RectCopy } from '../weights/bandedPixelRead';
import { BRUSH_TILE_PX, listTilesInRect, type BrushMaps } from '../weights/brushMaps';
import type { PixelRect } from '../weights/brushPass';
import type { LayerRect } from '../weights/releaseDrag';
import type { TileKey } from '../weights/undoStack';
import { NEUTRAL_HALF, type BrushTileMirror } from './brushTileMirror';

const SLICE_MS = 6;

type ReadableMaps = Pick<BrushMaps, 'readRect' | 'mapSizePx'>;
type RecordChange = (key: TileKey, before: Uint16Array, after: Uint16Array) => void;

interface Part {
  layer: number;
  rect: PixelRect;
  pending: Map<string, TileKey>;
  request?: RectCopy;
  pixels?: Uint16Array; // RGBA half floats of the rectangle, once arrived
}

interface Job {
  parts: Part[];
  record: RecordChange;
  done: () => void;
  lost: () => void;
}

export interface JobOptions {
  keys?: TileKey[]; // only these tiles of the rectangles; omitted: all of them
  lost?: () => void; // R70: the tiles will not come
}

const nameOf = ({ tx, ty }: TileKey): string => `${tx}/${ty}`;

// Lets input and drawing run between slices (a timer would be held back in a hidden tab).
function yieldThread(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(0);
  });
}

// One tile out of the pixels of `rect`.
function cutTile(pixels: Uint16Array, rect: PixelRect, { tx, ty }: TileKey): Uint16Array {
  const width = rect.x1 - rect.x0;
  const out = new Uint16Array(BRUSH_TILE_PX * BRUSH_TILE_PX).fill(NEUTRAL_HALF);
  const left = tx * BRUSH_TILE_PX;
  const bottom = ty * BRUSH_TILE_PX;
  const w = Math.min(BRUSH_TILE_PX, rect.x1 - left);
  const h = Math.min(BRUSH_TILE_PX, rect.y1 - bottom);
  for (let y = 0; y < h; y += 1) {
    let from = ((bottom + y - rect.y0) * width + (left - rect.x0)) * 4;
    for (let x = 0; x < w; x += 1, from += 4) out[y * BRUSH_TILE_PX + x] = pixels[from]!;
  }
  return out;
}

export class BrushReadback {
  private queue: Job[] = [];
  private generation = 0; // raised when the queue is emptied from outside the loop, so a loop still waiting is left behind
  private runningGeneration = -1;
  private waiting: (() => void)[] = [];

  constructor(
    private readonly maps: () => ReadableMaps,
    private readonly mirror: BrushTileMirror,
    private readonly failed: (error: unknown) => void = () => {},
  ) {}

  get busy(): boolean {
    return this.queue.length > 0;
  }

  // The rectangles must be aligned to the tile grid (clipped to the map). `record` gets each tile that changed, `done` follows.
  start(rects: LayerRect[], record: RecordChange, done: () => void, { keys, lost = () => {} }: JobOptions = {}): void {
    const wanted = keys && new Set(keys.map((key) => `${key.layer}/${nameOf(key)}`));
    const parts = rects.map(({ layer, rect }) => ({
      layer,
      rect,
      pending: new Map(
        listTilesInRect(this.maps().mapSizePx, rect)
          .filter(({ tx, ty }) => !wanted || wanted.has(`${layer}/${tx}/${ty}`))
          .map(({ tx, ty }) => [nameOf({ layer, tx, ty }), { layer, tx, ty }]),
      ),
    }));
    this.queue.push({ parts, record, done, lost });
    if (this.runningGeneration !== this.generation) void this.run();
  }

  // Takes every copy not taken yet. Call before something else writes the maps: the copies hold the maps as they are now.
  issueAll(): void {
    for (const job of this.queue) for (const part of job.parts) this.issue(part);
  }

  // Brings these tiles into the CPU copy at once. Call before the maps under them change or the copy is read.
  resolve(keys: Iterable<TileKey>): void {
    if (!this.busy) return;
    for (const key of keys) {
      for (const job of this.queue) {
        const part = job.parts.find((p) => p.layer === key.layer && p.pending.has(nameOf(key)));
        if (part) this.take(job, part, key);
      }
    }
  }

  // R70: everything still on its way, before returning.
  finishNow(): void {
    if (!this.busy) return;
    try {
      for (let job = this.queue[0]; job; job = this.queue[0]) {
        for (const part of job.parts) for (const key of part.pending.values()) this.take(job, part, key);
        this.queue.shift();
        job.done();
      }
    } catch (error) {
      this.fail(error);
      return;
    }
    this.generation += 1;
    this.release();
  }

  isPending(key: TileKey): boolean {
    return this.queue.some((job) => job.parts.some((part) => part.layer === key.layer && part.pending.has(nameOf(key))));
  }

  keysOfLayer(layer: number): TileKey[] {
    return this.queue.flatMap((job) => job.parts.filter((part) => part.layer === layer).flatMap((part) => [...part.pending.values()]));
  }

  settled(): Promise<void> {
    return this.busy ? new Promise((resolve) => this.waiting.push(resolve)) : Promise.resolve();
  }

  // The context is lost or the session is gone: what has not arrived is dropped. The oldest job is told: undoing it undoes
  // what came after it.
  cancel(): void {
    const oldest = this.queue[0];
    this.generation += 1;
    this.queue = [];
    oldest?.lost();
    this.release();
  }

  private fail(error: unknown): void {
    this.cancel();
    this.failed(error);
  }

  private issue(part: Part): void {
    if (part.request || part.pending.size === 0) return;
    part.request = this.maps().readRect(part.layer, part.rect);
    part.request.arrived.catch(() => {}); // seen where it is awaited
  }

  // A tile that cannot wait takes its whole rectangle at once, one read for all its tiles (a read per tile stalls the GPU
  // hundreds of times over).
  private take(job: Job, part: Part, key: TileKey): void {
    if (!part.pixels) {
      this.issue(part);
      part.pixels = part.request!.now();
    }
    const after = cutTile(part.pixels, part.rect, key);
    const before = this.mirror.peek(key);
    if (!this.mirror.sameTile(key, before, after)) {
      job.record(key, before, after);
      this.mirror.adopt(key, after);
    }
    part.pending.delete(nameOf(key));
  }

  private async run(): Promise<void> {
    const generation = this.generation;
    this.runningGeneration = generation;
    try {
      for (let job = this.queue[0]; job && generation === this.generation; job = this.queue[0]) {
        for (const part of job.parts) await this.runPart(job, part);
        if (this.queue[0] !== job) continue; // emptied meanwhile
        this.queue.shift();
        job.done();
      }
    } catch (error) {
      if (generation === this.generation) this.fail(error);
      return;
    }
    if (generation !== this.generation) return;
    this.runningGeneration = -1;
    this.release();
  }

  private async runPart(job: Job, part: Part): Promise<void> {
    if (this.queue[0] !== job || part.pending.size === 0) return;
    this.issue(part);
    const pixels = await part.request!.arrived; // a failure drops the release (R70)
    if (this.queue[0] !== job) return;
    part.pixels = pixels;
    while (this.queue[0] === job && part.pending.size > 0) {
      const started = performance.now();
      for (const key of part.pending.values()) {
        this.take(job, part, key);
        if (performance.now() - started >= SLICE_MS) break;
      }
      await yieldThread();
    }
    delete part.pixels;
    delete part.request;
  }

  private release(): void {
    this.waiting.splice(0).forEach((resolve) => resolve());
  }
}
