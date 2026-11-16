import { expect, test } from '@playwright/test';

type Rec = Record<string, unknown>;
let r: Rec;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window && 'cloneEngineFixture' in window.harness);
  r = await page.evaluate(() => window.harness.cloneEngineFixture()) as Rec;
  await page.close();
});

// Clone T5a: the engine's flow (specs/materialgen/clone).
test('TestCloneR6 nothing lifts while the highlight is empty; a highlight makes Clone available', () => {
  expect(r['initial']).toEqual(['highlight', false, true]);
  expect(r['cloneWithoutHighlight']).toBe('highlight');
  expect(r['highlighted']).toEqual([true, true]);
});

test('TestCloneR8 Clone floats a copy exactly over its source at scale 1', () => {
  expect(r['floating']).toEqual(['floating', false, true, 1]);
});

test('TestCloneR12 Confirm needs the copy moved and a Strength above 0; an unmoved Confirm writes nothing', () => {
  expect(r['unmovedConfirm']).toEqual(['floating', false]);
  expect(r['moved']).toEqual([true, true]);
  expect(r['strengthZero']).toBe(false);
  expect(r['strengthBack']).toBe(true);
});

test('TestCloneR10 changing Hardness while floating keeps the copy; R9a the scale is capped', () => {
  expect(r['fadeAfterHardness']).toBe(true);
  expect(r['scaleCapped']).toBe(true);
});

test('TestCloneR13 Esc on a floating copy discards it, writes nothing and keeps the highlight', () => {
  expect(r['escapeDiscards']).toEqual(['highlight', true, true, [false, false, false, false], false]);
});

test('TestCloneR12 Confirm writes colour, roughness+metal, height and normal as one undo step, never AO, and keeps the highlight', () => {
  const [result, phase, highlight, noCopy, changed, aoUnchanged, canUndo, applied] = r['confirmed'] as [unknown, string, boolean, boolean, boolean[], boolean, boolean, string[]];
  expect(result).toEqual({ applied: true, undoable: true });
  expect(phase).toBe('highlight');
  expect(highlight).toBe(true);
  expect(noCopy).toBe(true);
  expect(changed).toEqual([true, true, true, true]);
  expect(aoUnchanged).toBe(true);
  expect(canUndo).toBe(true);
  expect(applied).toEqual(['albedo', 'rough', 'metal', 'height', 'normal']);
});

test('TestCloneR16 Undo restores every map, Redo puts the placement back', () => {
  expect(r['undone']).toEqual([[false, false, false, false], false, true]);
  expect(r['redone']).toEqual([true, true, true, true]);
});

test('TestCloneR13 Esc in Highlight clears the highlight; leaving the mode drops copy and highlight', () => {
  expect(r['highlightCleared']).toEqual([false, false]);
  expect(r['left']).toEqual(['highlight', false, true]);
});

test('TestCloneR6 a highlight whose box is larger than the picture cannot be lifted', () => {
  expect(r['tooLarge']).toEqual(['too-large', false]);
});

test('no GL error', () => {
  expect(r['glError']).toBe(0);
});
