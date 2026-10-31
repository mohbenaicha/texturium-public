import { stampBrush, type BrushStamp } from '../../src/projection/engine/weights/stampBrush';
import { prepareSphere } from './brushHarness';

type Point = [number, number, number];

export interface BrushBenchRow {
  op: BrushStamp['op'];
  radius: number;
  layersTouched: number;
  submitMs: number; // CPU time per stamp to queue the passes, before any wait
  stampMs: number; // steady wall time per stamp, synchronised by a readback
  firstStampMs: number; // the first stamp of a stroke: scratch + coverage allocation and clear included
  renderCalls: number; // renderer.render calls per stamp
  gpuMs: Record<string, number> | null; // per pass kind, from timer queries
}

export interface BrushBenchSummary {
  ok: boolean;
  errorCode?: string;
  mapSizePx?: number;
  timerQuery?: boolean;
  rows?: BrushBenchRow[];
  holdFrameMs?: { radius: number; frameMs: number }[];
  peakBytes?: { idle: number; duringStroke: number; afterRelease: number };
}

const ALL_ACTIVE = [true, true, true, true, true, true];
const VALUES = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5];

const around = (index: number): Point => {
  const lon = ((index % 10) - 5) * 0.05;
  const lat = (Math.floor(index / 10) - 1) * 0.05;
  return [Math.sin(lon) * Math.cos(lat), Math.sin(lat), Math.cos(lon) * Math.cos(lat)];
};

// Measures the brush on the real GPU (nothing here is asserted): wall time per stamp, per-pass GPU time, hold frame cost and memory.
export async function brushBench(): Promise<BrushBenchSummary> {
  const setup = await prepareSphere();
  if ('errorCode' in setup) return { ok: false, errorCode: setup.errorCode };
  const { renderer, core, brush, ledger } = setup;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  // A real readback of one brush tile waits for every pass queued before it.
  const sync = (): void => {
    brush.readTile({ layer: 0, tx: 0, ty: 0 });
  };
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2') as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;

  let renderCalls = 0;
  let queries: { kind: string; query: WebGLQuery }[] = [];
  const originalRender = renderer.render.bind(renderer);
  renderer.render = ((scene: Parameters<typeof originalRender>[0], camera: Parameters<typeof originalRender>[1]) => {
    renderCalls += 1;
    if (!timer) return originalRender(scene, camera);
    const mesh = (scene as unknown as { children: { material?: { uniforms?: Record<string, { value: number }> } }[] }).children[0];
    const uniforms = mesh?.material?.uniforms;
    const kind = uniforms && 'uChannel' in uniforms ? (uniforms.uChannel!.value === 0 ? 'copy gain' : 'copy coverage') : uniforms && 'uCoverage' in uniforms ? 'stamp' : 'other';
    const query = gl.createQuery()!;
    gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
    originalRender(scene, camera);
    gl.endQuery(timer.TIME_ELAPSED_EXT);
    queries.push({ kind, query });
  }) as typeof renderer.render;

  const stamp = (op: BrushStamp['op'], radius: number, index: number): void => {
    stampBrush(renderer, brush, core, { point: around(index), radiusWorld: radius, hardness: 0.5, strength: 0.5, exposure: 0.25, op }, ALL_ACTIVE, VALUES);
  };
  const drain = (): Record<string, number> | null => {
    if (!timer) return null;
    sync();
    gl.finish();
    const totals: Record<string, number> = {};
    for (const { kind, query } of queries) {
      totals[kind] = (totals[kind] ?? 0) + Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / 1e6;
      gl.deleteQuery(query);
    }
    queries = [];
    return totals;
  };

  try {
    const rows: BrushBenchRow[] = [];
    const STAMPS = 20;
    for (const op of ['add', 'equalize'] as const) {
      for (const radius of [0.1, 0.3, 0.6, 1.0]) {
        brush.releaseScratch();
        sync();
        let began = performance.now();
        stamp(op, radius, 0);
        sync();
        const firstStampMs = performance.now() - began;
        for (let i = 1; i < 4; i += 1) stamp(op, radius, i); // warm up
        sync();
        drain();
        renderCalls = 0;
        began = performance.now();
        for (let i = 0; i < STAMPS; i += 1) stamp(op, radius, 4 + i);
        const submitMs = (performance.now() - began) / STAMPS;
        sync();
        const stampMs = (performance.now() - began) / STAMPS;
        const calls = renderCalls / STAMPS;
        const gpu = drain();
        if (gpu) for (const key of Object.keys(gpu)) gpu[key] = gpu[key]! / STAMPS;
        rows.push({ op, radius, layersTouched: calls / 3, submitMs, stampMs, firstStampMs, renderCalls: calls, gpuMs: gpu });
      }
    }

    // Hold: one stamp per frame for 60 frames at a large radius, frame time as the main thread sees it (to the next vsync).
    const holdFrameMs: { radius: number; frameMs: number }[] = [];
    for (const radius of [0.3, 1.0]) {
      brush.releaseScratch();
      stamp('add', radius, 0);
      sync();
      const frames = 60;
      const began = performance.now();
      for (let i = 0; i < frames; i += 1) {
        stamp('add', radius, 0);
        sync();
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }
      holdFrameMs.push({ radius, frameMs: (performance.now() - began) / frames });
    }

    // Memory: the ledger total idle, during a stroke and after the scratch is released.
    const total = (): number => ledger.entries().filter((entry) => entry.name.includes('brush')).reduce((sum, entry) => sum + entry.bytes, 0);
    brush.releaseScratch();
    const idle = total();
    stamp('add', 0.3, 0);
    const duringStroke = total();
    brush.releaseScratch();
    const afterRelease = total();

    return { ok: true, mapSizePx: brush.mapSizePx, timerQuery: timer !== null, rows, holdFrameMs, peakBytes: { idle, duringStroke, afterRelease } };
  } finally {
    renderer.render = originalRender;
    brush.releaseScratch();
    setup.dispose();
  }
}
