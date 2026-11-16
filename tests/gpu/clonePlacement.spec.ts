import { expect, test } from '@playwright/test';

type Rec = Record<string, unknown>;
let r: Rec;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window && 'clonePlacementFixture' in window.harness);
  r = await page.evaluate(() => window.harness.clonePlacementFixture()) as Rec;
  await page.close();
});

// Clone T2: the placement port, the normal override and the journal (specs/materialgen/clone).
test('TestCloneR12 a placement is applied as one undoable step and the maps it changed are listed for Done', () => {
  expect(r['placed']).toEqual([true, true, true]);
  expect((r['placementCoverage'] as unknown[])[0]).toEqual(['albedo', 'rough', 'metal', 'height', 'normal']);
  expect(r['changedAfter']).toEqual([true, true, true]);
});

test('TestCloneR15 a copied normal replaces the one beneath it exactly, whatever the destination slope', () => {
  const [, normal] = r['placementCoverage'] as [unknown, number[]];
  expect(Math.abs(normal[0]! - 128)).toBeLessThanOrEqual(1);
  expect(Math.abs(normal[1]! - 128)).toBeLessThanOrEqual(1);
  expect(normal[2]).toBe(255);
});

test('TestCloneR16 Undo after Confirm restores the bytes of every kind and Redo puts the placement back', () => {
  expect(r['undo']).toEqual([true, 0, 0, 0, 0]);
  expect(r['redo']).toEqual([true, 0, 0]);
});

test('TestCloneR8 a queued stroke is finished before the placement; stroke and placement undo in the order made', () => {
  expect(r['drainedFirst']).toBe(false);
  expect(r['order']).toEqual([true, true, false]);
  expect(r['nothingDrawn']).toEqual([null, false]);
});

test('TestCloneR12 a placement cannot start while a stroke is open', () => {
  expect(r['openRefuses']).toBeNull();
});

test('TestCloneR16 four wrapped copies save four rectangles, so a corner placement stays undoable; a picture-wide union does not', () => {
  expect(r['cornerRects']).toEqual([true, true]);
  expect(r['unionTooLarge']).toEqual([false, false, 'too-large-to-undo']);
});

test('TestCloneR14 a map that does not exist is not made by looking at it; ensureTargets makes the normal path and keeps height absent', () => {
  expect(r['lazyTargets']).toEqual([['false', 'false', 'null', 'null'], true, true, true, false]);
});

test('TestCloneR15 the painter reports the y sign of DirectX normal maps', () => {
  expect(r['ySign']).toEqual([-1, 1]);
});

test('no GL error', () => {
  expect(r['glError']).toBe(0);
});