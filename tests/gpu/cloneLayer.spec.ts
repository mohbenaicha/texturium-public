import { expect, test } from '@playwright/test';

type Rec = Record<string, unknown>;
let r: Rec;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window && 'cloneLayerFixture' in window.harness);
  r = await page.evaluate(() => window.harness.cloneLayerFixture()) as Rec;
  await page.close();
});

// Clone T3: the highlight mask, the edge fade, the layer capture and the bake (specs/materialgen/clone).
test('TestCloneR8 the copy shows its source map by map (colour, roughness, metal, height, normal), AO and everything outside untouched', () => {
  const worst = r['copyMatches'] as Record<string, number>;
  expect(worst['albedo']).toBeLessThanOrEqual(2);
  expect(worst['rough']).toBeLessThanOrEqual(1);
  expect(worst['height']).toBeLessThanOrEqual(1);
  expect(worst['normal']).toBeLessThanOrEqual(3);
  expect(worst['outside']).toBe(0);
  expect(worst['ao']).toBe(0);
});

test('TestCloneR8 the layer is a snapshot: painting over the source after the lift does not change the copy', () => {
  expect(r['snapshot']).toBeLessThanOrEqual(2);
});

test('TestCloneR14 a picture without height and normal maps copies colour and roughness+metal and makes no other map', () => {
  expect(r['presence']).toEqual([['albedo', 'orm'], true, false, false, false, true]);
});

test('TestCloneR10 Strength 0 changes no byte of any map', () => {
  expect(r['strengthZero']).toEqual([false, false, false, false]);
});

test('TestCloneR11 a copy over the right edge continues on the left; one inside the picture does not wrap', () => {
  const [wrapped, unwrapped] = r['wrap'] as [number[], number];
  for (const difference of wrapped) expect(difference).toBeLessThanOrEqual(2);
  expect(unwrapped).toBeLessThanOrEqual(2);
});

test('TestCloneR15 the copied normal is turned with the copy for OpenGL and DirectX maps', () => {
  // (0.404, 0, 0.835) is kept at unit length (0.436, 0, 0.9) and turned a quarter: OpenGL (0, 0.436) -> bytes (128, 183); DirectX stores y negated -> (128, 72)
  const opengl = r['turnOpengl'] as number[];
  const directx = r['turnDirectx'] as number[];
  expect(Math.abs(opengl[0]! - 128)).toBeLessThanOrEqual(3);
  expect(Math.abs(opengl[1]! - 183)).toBeLessThanOrEqual(3);
  expect(Math.abs(directx[0]! - 128)).toBeLessThanOrEqual(3);
  expect(Math.abs(directx[1]! - 72)).toBeLessThanOrEqual(3);
});

test('TestCloneR4 the highlight is made on first paint, painting twice is the same set, clear empties it, a disc is round and wraps', () => {
  expect(r['maskBeforePaint']).toBe(true);
  expect(r['cleared']).toBe(0);
  const [centre, farRight, cornerOfBox, insideEdge] = r['round'] as number[];
  expect(centre).toBe(255);
  expect(farRight).toBe(0);
  expect(cornerOfBox).toBe(0);
  expect(insideEdge).toBeGreaterThan(200);
  expect(r['maskWrap']).toBe(255);
});

test('TestCloneR10 the fade of hardness 1 is the highlight; a soft edge is a box blur of the stated radius', () => {
  const crisp = r['crisp'] as number[];
  expect(crisp).toEqual([255, 255, 0, 255, 0, 0]);
  const soft = r['soft'] as number[];
  const expected = [255, 135, 15, 0, 255, 240];
  soft.forEach((value, index) => expect(Math.abs(value - expected[index]!)).toBeLessThanOrEqual(2));
});

test('no GL error', () => {
  expect(r['glError']).toBe(0);
});
