// The exact pixel golden of the projection engine (P3 step 0). No tolerance: a refactor must not change one byte.
// The golden holds for one machine, GPU driver and Chrome; it is not a CI check.
//   record (on the commit before the change):  GOLDEN=record npx playwright test tests/gpu/projectionParity.spec.ts
//   compare (after the change, same machine):  npx playwright test tests/gpu/projectionParity.spec.ts
// Re-record on the old commit if the driver or Chrome changes.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import type { ParityRun, SetRun } from './projectionParityHarness';

const HARNESS = '/tests/gpu/projectionParityHarness.ts';
const BACKEND = process.env['GPU_BACKEND'] === 'swiftshader' ? 'swiftshader' : 'd3d11';
const GOLDEN = fileURLToPath(new URL(`./golden/projection-${BACKEND}.json`, import.meta.url));
const RECORD = process.env['GOLDEN'] === 'record';

type Harness = typeof import('./projectionParityHarness');

async function openHarness(page: Page): Promise<void> {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
}

// What the golden holds. The memory total after a rebuild is left out on purpose: it is believed to omit the existing view's textures
// (refactor proposal 3, B1), and a fix of that must not need a new golden.
function toGolden(run: ParityRun): unknown {
  const strip = (set: SetRun): unknown => ({ ...set, rebuilt: { ...set.rebuilt, memoryMiB: undefined } }); // JSON drops it
  return JSON.parse(JSON.stringify({ ...run, albedo: strip(run.albedo), mask: strip(run.mask) }));
}

let run: ParityRun;
let golden: ParityRun;

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  const page = await browser.newPage();
  await openHarness(page);
  run = await page.evaluate(async (path) => ((await import(/* @vite-ignore */ path)) as Harness).runProjectionParity(), HARNESS);
  await page.close();  if (RECORD) {
    mkdirSync(dirname(GOLDEN), { recursive: true });
    writeFileSync(GOLDEN, `${JSON.stringify(toGolden(run), null, 2)}\n`);
  }
  if (!existsSync(GOLDEN)) throw new Error(`No golden at ${GOLDEN}. Record it on the unchanged commit with GOLDEN=record.`);
  golden = JSON.parse(readFileSync(GOLDEN, 'utf8')) as ParityRun;
});

for (const kind of ['albedo', 'mask'] as const) {
  test.describe(`${kind} set`, () => {
    test('engine R30 R56 bake: pixels, touched texels and fill statistics match the golden (fill off and on, hidden texels, start image)', () => {
      const { bakeSmall, bake, bakeFilled } = run[kind].looks;
      expect({ bakeSmall, bake, bakeFilled }).toEqual({ bakeSmall: golden[kind].looks.bakeSmall, bake: golden[kind].looks.bake, bakeFilled: golden[kind].looks.bakeFilled });
      expect(bakeFilled.pixels).not.toBe(bake.pixels); // the case is live: filling changed something
    });

    test('engine R33 coverage mask matches the golden', () => {
      expect([run[kind].looks.coverage512, run[kind].looks.coverage1024]).toEqual([golden[kind].looks.coverage512, golden[kind].looks.coverage1024]);
    });

    test('engine R54 layer weight preview matches the golden', () => {
      expect(run[kind].looks.preview).toBe(golden[kind].looks.preview);
    });

    test('engine R32 R57, mode R16, mask-mode R9 the blend, existing view, debug view and layer coverage match the golden', () => {
      const { display } = run[kind].looks;
      expect(display).toEqual(golden[kind].looks.display);
      // each case is live: the views differ from one another
      expect(new Set(Object.values(display)).size).toBe(Object.keys(display).length);
    });

    test('engine R38 R55 exported layer values, max angle and brush tiles match the golden', () => {
      expect(run[kind].exported).toEqual(golden[kind].exported);
      expect(run[kind].exported.tileKeys.length).toBeGreaterThan(0);
      expect(run[kind].exported.maxAngleDeg).toBe(60);
      expect(run[kind].snapshot).toEqual(golden[kind].snapshot);
    });

    test('engine R38 R57, mask-mode R9 after a real context loss and rebuild() every picture equals the one before the loss', () => {
      const { looks, rebuilt, snapshot } = run[kind];
      expect(rebuilt.asRebuilt).toBe(looks.display['existing']); // values, existing view, underlay, mask opacity and max angle survived
      expect(rebuilt.looks).toEqual(looks);
      expect(rebuilt.exportedTileCount).toBe(0); // everything had been exported before the loss
      expect(rebuilt.snapshot).toEqual(snapshot);
      expect(rebuilt.asRebuilt).toBe(golden[kind].rebuilt.asRebuilt);
    });

    test('engine R35 R36 resident memory after each action matches the golden', () => {
      expect(run[kind].memoryMiB).toEqual(golden[kind].memoryMiB);
      // after a rebuild only bounds are checked (see toGolden)
      expect(run[kind].rebuilt.memoryMiB).toBeGreaterThan(0);
      expect(run[kind].rebuilt.memoryMiB).toBeLessThanOrEqual(run[kind].memoryMiB['display']!);
    });
  });
}

test('engine R16 R17 entry allocates the same ledger entries, with the same peak, and frees them all', () => {
  expect(run.auxEntry).toEqual(golden.auxEntry);
  expect(run.auxEntry.ledgerAfterDispose).toEqual({});
});

test('engine R4 R9 the chosen cameras and the captured atlas match the golden', () => {
  expect(run.inputs).toEqual(golden.inputs);
});

test('engine R30 (renderer state): session calls leave the render target, clear colour, clear alpha and autoClear as they found them', async ({ page }) => {
  test.setTimeout(240_000);
  await openHarness(page);
  const checks = await page.evaluate(async (path) => ((await import(/* @vite-ignore */ path)) as Harness).rendererStateKept(), HARNESS);
  expect(checks).toEqual(
    ['createSession', 'stamp', 'bake', 'layerWeightPreview', 'coverageMask', 'setDebugProjection', 'rebuild'].map((call) => ({ call, targetKept: true, clearColourKept: true, clearAlphaKept: true, autoClearKept: true })),
  );
});
