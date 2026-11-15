import { expect, test } from '@playwright/test';

type Rec = Record<string, unknown>;
let r: Rec;
const near = (actual: unknown, expected: number[], tolerance = 1): void => {
  const values = actual as number[];
  expected.forEach((value, index) => expect(Math.abs(values[index]! - value), `${JSON.stringify(actual)} vs ${JSON.stringify(expected)}`).toBeLessThanOrEqual(tolerance));
};

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window && 'paintStampsFixture' in window.harness);
  r = await page.evaluate(() => window.harness.paintStampsFixture()) as Rec;
  await page.close();
});

// Compositing T3 (architecture A4): the stamp painter on real WebGL2.
test('R17 hardness: a hard stamp is flat to its edge, a soft one fades out; outside is untouched', () => {
  near(r['hardCentre'], [200, 100, 50, 255]);
  near(r['hardNearEdge'], [200, 100, 50, 255]);
  near(r['softCentre'], [200, 100, 50, 255]);
  expect((r['softNearEdge'] as number[])[0]!, 'a soft stamp is almost the base near its edge').toBeLessThan(140);
  near(r['outsideStamp'], [128, 128, 128, 255], 0);
});

test('R17 albedo blends in linear light with alpha 255; roughness and metal blend as bytes; the AO channel is never written', () => {
  const white = r['albedoHalfWhite'] as number[];
  expect(white[0]!, '128 sRGB halfway to white in linear light is about 205').toBeGreaterThanOrEqual(202);
  expect(white[0]!).toBeLessThanOrEqual(208);
  expect(white[3]).toBe(255);
  near(r['ormHalf'], [77, 90, 128, 255]);
  near(r['ormFull'], [77, 51, 255, 255], 1);
  near(r['ormFar'], [77, 128, 128 - 128, 255], 0);
});

test('R18 height: replace, strength, additive up and down, clamp, and untouched without the switch', () => {
  expect(Math.abs((r['heightReplace'] as number) - 204)).toBeLessThanOrEqual(1);
  expect(Math.abs((r['heightReplaceHalf'] as number) - 166)).toBeLessThanOrEqual(1);
  expect(Math.abs((r['heightAddUp'] as number) - 179)).toBeLessThanOrEqual(1);
  expect(Math.abs((r['heightAddDown'] as number) - 77)).toBeLessThanOrEqual(1);
  expect(r['heightAddClamp']).toBe(255);
  expect(r['heightUntouchedDiffs']).toBe(0);
});

test('R19 Edge burn: raise tilts the edges outwards, dent the other way, DirectX flips green, the base stays, order does not matter', () => {
  expect((r['burnLeft'] as number[])[0]!, 'left edge faces left').toBeLessThan(100);
  expect((r['burnRight'] as number[])[0]!, 'right edge faces right').toBeGreaterThan(156);
  expect((r['burnTop'] as number[])[1]!, 'top edge faces up (OpenGL: +Y up)').toBeGreaterThan(156);
  expect((r['burnBottom'] as number[])[1]!, 'bottom edge faces down').toBeLessThan(100);
  near(r['burnCentre'], [160, 128, 240, 255], 0);
  near(r['burnFar'], [160, 128, 240, 255], 0);
  expect((r['dentLeft'] as number[])[0]!, 'dent reverses raise').toBeGreaterThan(156);
  expect((r['dentTop'] as number[])[1]!).toBeLessThan(100);
  expect((r['directxLeft'] as number[])[0]!, 'DirectX keeps red').toBeLessThan(100);
  expect((r['directxTop'] as number[])[1]!, 'DirectX inverts green').toBeLessThan(100);
  expect(r['burnOrderMax'], 'slopes add in any order, in one call or split').toBeLessThanOrEqual(1);
  expect(r['burnMoved'] as number).toBeGreaterThan(100);
  expect(r['normalWithoutBurnDiffs'], 'no Edge burn, no change to the normal').toBe(0);
});

test('R75 Edge burn: the summed tilt never leans the normal more than the limit, and a gentle slope is untouched', () => {
  expect(r['burnStackedTilt'] as number, 'stacked crisp stamps are limited').toBeLessThanOrEqual(1.08);
  expect(r['burnSingleTilt'] as number, 'a soft single stamp still tilts').toBeGreaterThan(0.3);
});

test('R76 Edge burn: the bevel is as wide and as strong on a large stamp as on a small one', () => {
  for (const name of ['Half', 'Full']) {
    expect(r[`burnDisc${name}Peak`] as number, `${name}: the bevel is as strong on a soft edge`).toBeGreaterThan(0.5);
    expect(r[`burnDisc${name}Peak`] as number, `${name}: and no further than R75's limit`).toBeLessThanOrEqual(1.08);
  }
  const widths = `half ${String(r['burnDiscHalfWidth'])}, full ${String(r['burnDiscFullWidth'])}`;
  expect(Math.abs((r['burnDiscHalfWidth'] as number) - (r['burnDiscFullWidth'] as number)), `bevel width, small against large: ${widths}`).toBeLessThanOrEqual(2);
  expect(r['burnDiscHalfWidth'] as number, `bevel is sharp, a few texels: ${widths}`).toBeLessThanOrEqual(6);
  expect(r['burnDiscFullWidth'] as number, `bevel is sharp, a few texels: ${widths}`).toBeLessThanOrEqual(6);
});

test('R77 Edge burn: a wider Burn width gives a wider bevel', () => {
  const widths = `width 1: ${String(r['burnWidth1'])}, width 8: ${String(r['burnWidth8'])}`;
  expect((r['burnWidth8'] as number) - (r['burnWidth1'] as number), `bevel texels, ${widths}`).toBeGreaterThanOrEqual(4);
});

test('R16 wrap: a stamp over an edge continues on the opposite side; unwrapped coordinates reduce into the picture', () => {
  near(r['wrapLeft'], [200, 100, 50, 255]);
  near(r['wrapRight'], [200, 100, 50, 255]);
  near(r['wrapMiddle'], [128, 128, 128, 255], 0);
  near(r['unwrappedCentre'], [200, 100, 50, 255]);
});

test('R11 R12 the shape tile, its orientation, rotation and invert', () => {
  // probes: tl tr bl br are 20 texels from the centre diagonally; corner is the top-left corner region of the stamp box
  expect(r['leftHalf']).toEqual({ tl: true, tr: false, bl: true, br: false, corner: true });
  expect(r['leftHalfInverted']).toEqual({ tl: false, tr: true, bl: false, br: true, corner: false });
  expect(r['leftHalfTurned180']).toEqual({ tl: false, tr: true, bl: false, br: true, corner: false });
  expect(r['leftHalfTurned90'], 'positive angles turn counter-clockwise: the left half goes to the bottom').toEqual({ tl: false, tr: false, bl: true, br: true, corner: false });
  expect(r['topHalf'], 'the first atlas rows are the top of the shape').toEqual({ tl: true, tr: true, bl: false, br: false, corner: true });
  expect(r['disc']).toEqual({ tl: true, tr: true, bl: true, br: true, corner: false });
  expect(r['black'], 'a black tile paints nothing').toEqual({ tl: false, tr: false, bl: false, br: false, corner: false });
});

test('R20 missing maps start flat; given maps start byte exact; nothing outside the dirty rectangle changes', () => {
  near(r['defaultAlbedo'], [128, 128, 128, 255], 0);
  near(r['defaultOrm'], [255, 128, 0, 255], 0);
  near(r['defaultHeight'], [128], 0);
  near(r['defaultNormal'], [128, 128, 255, 255], 0);
  expect(r['startDiffs']).toEqual([0, 0, 0, 0]);
  expect(r['outsideRectDiffs']).toEqual([0, 0, 0, 0]);
  expect(r['insideRectChanged'] as number).toBeGreaterThan(50);
  const rect = r['rect'] as { x0: number; y0: number; x1: number; y1: number };
  expect(rect.x1 - rect.x0, 'the rectangle bounds both stamps and not the whole picture').toBeGreaterThan(40);
  expect(rect.y1 - rect.y0).toBeLessThan(256);
});

test('B2 the mips are not rebuilt per draw, only on demand', () => {
  expect(r['mipBefore'] as number, 'level 6 still shows the base grey').toBeLessThan(62);
  expect(r['mipAfter'] as number, 'after rebuildMipmaps it shows the stamp colour').toBeGreaterThan(138);
});

test('A4.3 a call with more stamps than one draw holds draws them all; no stamps is no work', () => {
  expect(r['manyFirst']).toBe(200);
  expect(r['manyLast']).toBe(200);
  expect(r['emptyPaint']).toBeNull();
});

test('A4.5 the renderer is left as found', () => {
  expect(r['stateTarget']).toBe(true);
  expect(r['stateAutoClear']).toBe(true);
  expect(r['stateClear']).toEqual([0x123456, 0.25]);
  expect(r['stateViewport']).toEqual([1, 2, 3, 4]);
  expect(r['stateColourMask']).toEqual([true, true, true, true]);
  expect(r['stateScissor']).toBe(false);
});

test('R28 painting again grows no resources and dispose frees them', () => {
  expect(r['growth']).toEqual([0, 0]);
  expect(r['leftAfterDispose']).toEqual([0, 0]);
  expect(r['glError']).toBe(0);
});
