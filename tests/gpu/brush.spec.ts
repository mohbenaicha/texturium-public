import { expect, test } from '@playwright/test';

type Point = [number, number, number];
type Step = { op: 'add' | 'remove' | 'equalize' | 'restore'; point: Point; radius: number; hardness: number; strength: number; exposure?: number; newStroke?: boolean };

const CUTOFF_COS = Math.cos((75 * Math.PI) / 180);
const FRONT: Point = [0, 0, 1];
const RADIUS = 0.3;
// A point on the unit sphere `degrees` from the front, in the horizontal plane.
const at = (degrees: number): Point => [Math.sin((degrees * Math.PI) / 180), 0, Math.cos((degrees * Math.PI) / 180)];
// A point on the unit sphere `longitude` degrees to the side and `latitude` degrees up from the front.
const onSphere = (longitude: number, latitude: number): Point => {
  const lon = (longitude * Math.PI) / 180;
  const lat = (latitude * Math.PI) / 180;
  return [Math.sin(lon) * Math.cos(lat), Math.sin(lat), Math.cos(lon) * Math.cos(lat)];
};
const step = (op: Step['op'], strength: number, point: Point = FRONT, hardness = 1, radius = RADIUS): Step => ({ op, point, radius, hardness, strength });
// The same step as a stroke of its own: the stroke coverage (R53) is dropped before it.
const stroke = (s: Step): Step => ({ ...s, newStroke: true });
// R13 and R25: the weight of a gain, and the gain that has a given weight ratio (independent copies of the formulas, not the engine's).
const beta = (gain: number): number => Math.min(gain, 1.8) / (2 - Math.min(gain, 1.8));
const targetFor = (ratio: number): number => (2 * Math.min(9, ratio)) / (1 + Math.min(9, ratio));
// R53: the coverage a straight pass leaves at a pixel `lateral` radii off the path (stamps `spacing` radii apart, exposure = spacing),
// with the brush falloff of hardness `hardness`; the stamp positions are exact, so this is the idealised value.
function passCoverage(lateral: number, spacing: number, hardness: number): number {
  let coverage = 0;
  for (let along = -1.2; along <= 1.2 + 1e-9; along += spacing) {
    const distance = Math.hypot(along, lateral);
    const edge = hardness;
    const t = Math.min(1, Math.max(0, (distance - edge) / (1 - edge)));
    const falloff = distance <= edge ? 1 : 1 - t * t * (3 - 2 * t);
    if (falloff > coverage) {
      const next = coverage + (1 - Math.pow(0.1, spacing)) * (falloff - coverage);
      coverage = falloff - next < 0.001 ? falloff : next;
    }
  }
  return coverage;
}
// A straight pass over the front of the sphere: stamps along the equator, `spacing` radii apart (chord length), exposure = spacing.
function passSteps(spacing: number, strength: number, op: Step['op'], hardness: number): Step[] {
  const stepAngle = (2 * Math.asin((spacing * RADIUS) / 2) * 180) / Math.PI;
  const steps: Step[] = [];
  for (let angle = -1.2 * RADIUS * (180 / Math.PI); angle <= 1.2 * RADIUS * (180 / Math.PI); angle += stepAngle) {
    steps.push({ op, point: at(angle), radius: RADIUS, hardness, strength, exposure: spacing });
  }
  return steps;
}

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

// Runs a stamp script on a sphere and reads the gain of every layer at the first step's point.
async function run(page: import('@playwright/test').Page, steps: Step[], options: { active?: boolean[]; layerValues?: number[]; probes?: { layer: number; point: Point }[]; occluder?: boolean } = {}) {
  const request = {
    steps,
    ...(options.active ? { active: options.active } : {}),
    ...(options.layerValues ? { layerValues: options.layerValues } : {}),
    ...(options.occluder ? { occluder: true } : {}),
    probes: options.probes ?? [],
  };
  const result = await page.evaluate((r) => window.harness.brushScript(r), request);
  expect(result.ok).toBe(true);
  return result;
}

// The layers whose camera sees a point at the given angle from the front, with their facing cosines.
async function facing(page: import('@playwright/test').Page, point: Point): Promise<{ layer: number; cosine: number; taper: number }[]> {
  const result = await run(page, [step('add', 0, point)]);
  return result.layerCosines!.map((cosine, layer) => ({ layer, cosine, taper: result.layerTapers![layer]! })).filter(({ cosine }) => cosine > CUTOFF_COS);
}

test('R24 a stamp changes only the layers that see the point, and hidden layers keep every tile', async ({ page }) => {
  test.setTimeout(120_000);
  const result = await run(page, [step('add', 0.5)]);
  const seeing = result.layerCosines!.map((cosine) => cosine > CUTOFF_COS);
  expect(seeing.filter(Boolean)).toHaveLength(1); // the front layer; the sides are at 90 degrees, the back at 180
  expect(result.changedLayers).toEqual(seeing);
});

test('R24 a layer that faces the point but whose view is blocked by another surface is not written', async ({ page }) => {
  test.setTimeout(120_000);
  // A disc in front of the sphere hides the front point from the front camera; the front camera still faces it head on.
  const blocked = await run(page, [step('add', 0.5)], { occluder: true });
  expect(blocked.layerCosines![0]).toBeGreaterThan(0.99);
  expect(blocked.changedLayers).toEqual([false, false, false, false, false, false]);
  // The same layer is written where the disc does not cover the sphere.
  const open = await run(page, [step('add', 0.5, at(65))], { occluder: true });
  expect(open.changedLayers![0]).toBe(true);
});

test('R24 a stamp writes the active layers only', async ({ page }) => {
  test.setTimeout(120_000);
  const [front] = await facing(page, FRONT);
  const active = [0, 1, 2, 3, 4, 5].map((layer) => layer !== front!.layer);
  const result = await run(page, [step('add', 0.5)], { active });
  expect(result.changedLayers).toEqual([false, false, false, false, false, false]);
});

test('R24 a lone stamp moves the gain toward 2 (add) or 0 (remove) by strength times falloff, from a start of 1', async ({ page }) => {
  test.setTimeout(120_000);
  const [front] = await facing(page, FRONT);
  const probes = [{ layer: front!.layer, point: FRONT }];
  expect((await run(page, [step('add', 0.5)], { probes })).values![0]).toBeCloseTo(1.5, 1);
  expect((await run(page, [step('remove', 0.4)], { probes })).values![0]).toBeCloseTo(0.6, 1);
  expect((await run(page, [], { probes })).values![0]).toBeCloseTo(1, 3); // untouched layers start at 1
});

test('R24 equal strength add and remove move the visible share by equal amounts', async ({ page }) => {
  test.setTimeout(120_000);
  const [front] = await facing(page, FRONT);
  const probes = [{ layer: front!.layer, point: FRONT }];
  const share = (gain: number): number => beta(gain) / (beta(gain) + 1); // an even two-layer overlap
  const added = (await run(page, [step('add', 0.3)], { probes })).values![0]!;
  const removed = (await run(page, [step('remove', 0.3)], { probes })).values![0]!;
  expect(share(added) - 0.5).toBeCloseTo(0.5 - share(removed), 2);
});

test('R24 falloff is 1 inside hardness times radius and eases to 0 at the radius', async ({ page }) => {
  test.setTimeout(120_000);
  const [front] = await facing(page, FRONT);
  // Distances on the sphere surface (chord length) from the stamp point, radius 0.3, hardness 0.5, strength 0.5.
  const distances = [0, 0.15, 0.225, 0.3, 0.4];
  const angleOf = (d: number): number => (2 * Math.asin(d / 2) * 180) / Math.PI;
  const probes = distances.map((d) => ({ layer: front!.layer, point: at(angleOf(d)) }));
  const { values } = await run(page, [step('add', 0.5, FRONT, 0.5, 0.3)], { probes });
  const expected = [1.5, 1.5, 1.25, 1, 1]; // falloff 1, 1, 0.5 (halfway through the smoothstep), 0, 0
  expected.forEach((value, i) => expect(values![i]).toBeCloseTo(value, 1));
});

test('R28 gain stays within 0 and 2, however hard the stroke', async ({ page }) => {
  test.setTimeout(120_000);
  const [front] = await facing(page, FRONT);
  const probes = [{ layer: front!.layer, point: FRONT }];
  expect((await run(page, [step('add', 1), step('add', 1), step('add', 1)], { probes })).values![0]).toBeCloseTo(2, 2);
  expect((await run(page, [step('remove', 1), step('remove', 1)], { probes })).values![0]).toBeCloseTo(0, 2);
});

test('R28 strokes apply in the order given: the same strokes in another order give another result', async ({ page }) => {
  test.setTimeout(120_000);
  const [front] = await facing(page, FRONT);
  const probes = [{ layer: front!.layer, point: FRONT }];
  const addThenRemove = await run(page, [step('add', 1), stroke(step('remove', 0.5))], { probes });
  const removeThenAdd = await run(page, [step('remove', 0.5), stroke(step('add', 1))], { probes });
  expect(addThenRemove.values![0]).toBeCloseTo(1, 2); // 1 -> 2 -> halfway to 0
  expect(removeThenAdd.values![0]).toBeCloseTo(2, 2); // 1 -> 0.5 -> all the way to 2
});

test('R28 the same stamps on the same GPU give identical gains', async ({ page }) => {
  test.setTimeout(120_000);
  const seeing = await facing(page, at(40));
  const probes = seeing.map(({ layer }) => ({ layer, point: at(40) }));
  const steps = [step('add', 0.37, at(40), 0.6), step('equalize', 0.8, at(40)), step('remove', 0.21, at(35), 0.3, 0.2)];
  const first = await run(page, steps, { probes });
  const second = await run(page, steps, { probes });
  expect(second.values).toEqual(first.values);
});

test('R27 a restore stamp moves the gain back toward 1 by strength times falloff', async ({ page }) => {
  test.setTimeout(120_000);
  const [front] = await facing(page, FRONT);
  const probes = [{ layer: front!.layer, point: FRONT }];
  expect((await run(page, [step('add', 1), stroke(step('restore', 0.5))], { probes })).values![0]).toBeCloseTo(1.5, 1);
  expect((await run(page, [step('remove', 0.6), stroke(step('restore', 1))], { probes })).values![0]).toBeCloseTo(1, 2);
  expect((await run(page, [step('remove', 0.6), stroke(step('restore', 0.5))], { probes })).values![0]).toBeCloseTo(0.7, 1);
});

const lateralDegrees = (lateral: number): number => (2 * Math.asin((lateral * RADIUS) / 2) * 180) / Math.PI;

test('R53 one pass of stamps 0.25 radius apart gives the coverage of the idealised pass: near S on the centre line, falling smoothly to the rim', async ({ page }) => {
  test.setTimeout(180_000);
  const [front] = await facing(page, FRONT);
  const laterals = [0, 0.5, 0.7, 0.9];
  const probes = laterals.map((lateral) => ({ layer: front!.layer, point: onSphere(0, lateralDegrees(lateral)) }));
  const { values } = await run(page, passSteps(0.25, 1, 'add', 0.5), { probes });
  const coverage = values!.map((gain) => gain - 1); // strength 1 and a start of 1: the gain is 1 + coverage
  laterals.forEach((lateral, i) => expect(Math.abs(coverage[i]! - passCoverage(lateral, 0.25, 0.5))).toBeLessThan(0.07));
  expect(coverage[0]!).toBeGreaterThan(0.9);
  expect(coverage[0]!).toBeLessThanOrEqual(1);
  for (let i = 1; i < coverage.length; i += 1) expect(coverage[i]!).toBeLessThan(coverage[i - 1]!);
  expect(coverage[2]!).toBeGreaterThan(0.2); // 0.7 radius: inside the soft rim, not already 0 or 1
  expect(coverage[2]!).toBeLessThan(0.65);
});

test('R53 a pass gives nearly the same gain at stamp spacing 0.25 radius and 0.05 radius', async ({ page }) => {
  test.setTimeout(240_000);
  const [front] = await facing(page, FRONT);
  const laterals = [0, 0.5, 0.7];
  const probes = laterals.map((lateral) => ({ layer: front!.layer, point: onSphere(0, lateralDegrees(lateral)) }));
  const coarse = (await run(page, passSteps(0.25, 0.6, 'remove', 0.5), { probes })).values!;
  const fine = (await run(page, passSteps(0.05, 0.6, 'remove', 0.5), { probes })).values!;
  coarse.forEach((gain, i) => expect(Math.abs(gain - fine[i]!)).toBeLessThan(0.05));
});

test('R53 stamps inside one stroke never move the gain past strength of the way, however many there are', async ({ page }) => {
  test.setTimeout(120_000);
  const [front] = await facing(page, FRONT);
  const probes = [{ layer: front!.layer, point: FRONT }];
  const many = Array.from({ length: 12 }, () => ({ ...step('add', 0.5), exposure: 0.25 }));
  const { values } = await run(page, many, { probes });
  expect(values![0]).toBeLessThanOrEqual(1.5 + 1e-3);
  expect(values![0]).toBeGreaterThan(1.49);
});

test('R53 a second stroke builds on the first: two strokes of strength S reach 1 - (1 - S)^2 of the way', async ({ page }) => {
  test.setTimeout(120_000);
  const [front] = await facing(page, FRONT);
  const probes = [{ layer: front!.layer, point: FRONT }];
  expect((await run(page, [step('add', 0.5), stroke(step('add', 0.5))], { probes })).values![0]).toBeCloseTo(1.75, 2);
  expect((await run(page, [step('remove', 0.5), stroke(step('remove', 0.5))], { probes })).values![0]).toBeCloseTo(0.25, 2);
});

test('R53 holding builds up: the same total exposure gives the same gain however it is split into stamps', async ({ page }) => {
  test.setTimeout(120_000);
  const [front] = await facing(page, FRONT);
  const probes = [{ layer: front!.layer, point: FRONT }];
  const split = (count: number): Step[] => Array.from({ length: count }, () => ({ ...step('add', 0.5), exposure: 0.5 / count }));
  const expected = 1 + 0.5 * (1 - Math.pow(0.1, 0.5)); // half a radius of exposure on a hard core
  expect((await run(page, split(10), { probes })).values![0]).toBeCloseTo(expected, 1);
  expect(Math.abs((await run(page, split(10), { probes })).values![0]! - (await run(page, split(30), { probes })).values![0]!)).toBeLessThan(0.01);
  expect((await run(page, split(10), { probes })).values![0]!).toBeLessThan((await run(page, split(40).concat(split(40)), { probes })).values![0]!); // more hold, more effect
});

test('R25 equalize sets each seeing layer to mean weight over G times m, directly from the current weights', async ({ page }) => {
  test.setTimeout(120_000);
  const seeing = await facing(page, at(40));
  expect(seeing).toHaveLength(2); // front and right see this point
  const probes = seeing.map(({ layer }) => ({ layer, point: at(40) }));
  const { values } = await run(page, [step('equalize', 1, at(40))], { probes });
  const g = seeing.map(({ cosine, taper }) => cosine * cosine * taper); // G = cos^2 * edge taper (R13)
  const mean = (g[0]! + g[1]!) / 2; // layer values are neutral: m = 1 and b = 1
  // The engine takes normals from the depth map, which follow the flat faces of the sphere mesh, so allow 10% on G.
  g.forEach((weight, i) => expect(Math.abs(values![i]! - targetFor(mean / weight)) / targetFor(mean / weight)).toBeLessThan(0.1));
  expect(Math.abs(g[0]! * beta(values![0]!) - g[1]! * beta(values![1]!)) / mean).toBeLessThan(0.15); // the weights G * beta(b) now agree
  values!.forEach((gain) => expect(gain).toBeLessThanOrEqual(1.8 + 1e-3)); // equalize never enters the exclusive range
});

test('R25 equalize uses the layer multipliers: the weights G * m * beta(b) agree afterwards when the layer values are not neutral', async ({ page }) => {
  test.setTimeout(120_000);
  const seeing = await facing(page, at(40));
  expect(seeing).toHaveLength(2);
  const values = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
  // The layer facing the point more gets the lower value, so both targets stay inside the gain range [0, 2].
  const [facingMore, facingLess] = seeing[0]!.cosine > seeing[1]!.cosine ? [seeing[0]!, seeing[1]!] : [seeing[1]!, seeing[0]!];
  values[facingMore.layer] = 0.3; // m = 0.6
  values[facingLess.layer] = 0.8; // m = 1.6
  const probes = seeing.map(({ layer }) => ({ layer, point: at(40) }));
  const gains = (await run(page, [step('equalize', 1, at(40))], { probes, layerValues: values })).values!;
  const weights = seeing.map(({ layer, cosine, taper }, i) => cosine * cosine * taper * 2 * values[layer]! * beta(gains[i]!));
  const mean = (weights[0]! + weights[1]!) / 2;
  expect(Math.abs(weights[0]! - weights[1]!) / mean).toBeLessThan(0.15);
  // The multiplier matters: neutral values would leave the gains at different numbers.
  const neutral = (await run(page, [step('equalize', 1, at(40))], { probes })).values!;
  expect(Math.abs(gains[0]! - neutral[0]!)).toBeGreaterThan(0.1);
});

test('R24 a strength above 1 counts as 1 for add, remove, restore and equalize', async ({ page }) => {
  test.setTimeout(120_000);
  const [front] = await facing(page, FRONT);
  const probes = [{ layer: front!.layer, point: FRONT }];
  expect((await run(page, [step('remove', 0.5), stroke(step('add', 1.5))], { probes })).values![0]).toBeCloseTo(2, 2);
  expect((await run(page, [step('add', 0.5), stroke(step('remove', 1.5))], { probes })).values![0]).toBeCloseTo(0, 2);
  expect((await run(page, [step('remove', 0.5), stroke(step('restore', 1.5))], { probes })).values![0]).toBeCloseTo(1, 2);
});

test('R25 equalize moves only part of the way when strength is below 1', async ({ page }) => {
  test.setTimeout(120_000);
  const seeing = await facing(page, at(40));
  const probes = seeing.map(({ layer }) => ({ layer, point: at(40) }));
  const full = (await run(page, [step('equalize', 1, at(40))], { probes })).values!;
  const half = (await run(page, [step('equalize', 0.5, at(40))], { probes })).values!;
  half.forEach((value, i) => expect(value).toBeCloseTo(1 + 0.5 * (full[i]! - 1), 1));
});

test('R25 equalize is a direct function of the current state: repeating it does not drift', async ({ page }) => {
  test.setTimeout(120_000);
  const seeing = await facing(page, at(40));
  const probes = seeing.map(({ layer }) => ({ layer, point: at(40) }));
  const once = (await run(page, [step('equalize', 1, at(40))], { probes })).values!;
  const thrice = (await run(page, [step('equalize', 1, at(40)), stroke(step('equalize', 1, at(40))), stroke(step('equalize', 1, at(40)))], { probes })).values!;
  thrice.forEach((value, i) => expect(Math.abs(value - once[i]!)).toBeLessThan(0.02));
});

test('R25 equalize leaves out inactive layers and layers that do not see the point', async ({ page }) => {
  test.setTimeout(120_000);
  const seeing = await facing(page, at(40));
  const [kept, left] = [seeing[0]!, seeing[1]!];
  const active = [0, 1, 2, 3, 4, 5].map((layer) => layer !== left.layer);
  const probes = [kept, left].map(({ layer }) => ({ layer, point: at(40) }));
  const { values, changedLayers } = await run(page, [step('equalize', 1, at(40))], { active, probes });
  expect(values![0]).toBeCloseTo(1, 1); // equalised against itself alone: nothing to do
  expect(values![1]).toBeCloseTo(1, 3); // inactive: untouched
  expect(changedLayers!.filter(Boolean).length).toBeLessThanOrEqual(1);
});

test('R24 the gain scales a layer weight in the live blend: gain 0 leaves the aux colour, gain 1 the layer colour', async ({ page }) => {
  test.setTimeout(120_000);
  const result = await page.evaluate(() => window.harness.brushBlendFixture());
  expect(result.ok).toBe(true);
  // The aux colour is in the blend at weight 0.01, which lifts the blue channel by about 7 in sRGB.
  result.before!.forEach((channel, i) => expect(Math.abs(channel - [220, 40, 40][i]!)).toBeLessThanOrEqual(9));
  result.erased!.forEach((channel, i) => expect(Math.abs(channel - [40, 40, 220][i]!)).toBeLessThanOrEqual(4));
  expect(result.halfErased![0]).toBeGreaterThan(150); // gain 0.5: mostly the layer again
  expect(result.halfErased![2]).toBeLessThan(120);
});

test('R42 R52 a layer painted to the top and then removed to value 0 leaves a texel another core layer covers to that layer, not to aux', async ({ page }) => {
  // Known bug: the brush takeover stays on at layer value 0, so aux shows. Remove this line with the fix.
  test.fail();
  test.setTimeout(120_000);
  const result = await page.evaluate(() => window.harness.paintedThenRemovedFixture());
  expect(result.ok).toBe(true);
  const near = (pixel: number[] | undefined, colour: number[]): void => {
    expect(pixel).toHaveLength(3);
    pixel!.forEach((channel, i) => expect(Math.abs(channel - colour[i]!), `pixel ${pixel} expected near ${colour}`).toBeLessThanOrEqual(9));
  };
  // The setup holds: the stroke reached the top gain, the drag reached value 0, and each step alone behaves.
  expect(result.frontGain).toBe(2);
  expect(result.frontValue).toBe(0);
  near(result.painted, [220, 40, 40]); // painted: red Front alone (R52)
  near(result.removedUnpainted, [40, 40, 220]); // removed: blue Right alone (R40)
  near(result.paintedThenRemoved, [40, 40, 220]); // blue Right still covers the texel, so green aux must not show (R42)
});

test('R35 brush maps are tracked in the ledger, the scratch only while painting, and everything is freed on dispose', async ({ page }) => {
  test.setTimeout(120_000);
  const result = await run(page, [step('add', 0.5)]);
  const t = result.mapSizePx!;
  expect(result.ledgerAfterStamps!['brush maps']).toBe(6 * t * t * 2);
  expect(Object.keys(result.ledgerAfterStamps!).some((name) => name.startsWith('brush scratch'))).toBe(true);
  expect(Object.keys(result.ledgerAfterStamps!).some((name) => name.startsWith('brush stroke coverage'))).toBe(true); // R53
  expect(result.ledgerAfterStamps!['brush scratch (transient)']).toBe(6 * t * t * 4); // new gain and new coverage, 16-bit floats
  expect(result.ledgerAfterStamps!['brush stroke coverage (transient)']).toBe(6 * t * t * 2);
  expect(Object.keys(result.ledgerAfterRelease!).some((name) => name.startsWith('brush scratch') || name.startsWith('brush stroke coverage'))).toBe(false);
  expect(result.ledgerAfterRelease!['brush maps']).toBe(6 * t * t * 2);
  expect(Object.keys(result.ledgerAfterDispose!).some((name) => name.startsWith('brush'))).toBe(false);
});

test('R29 undo and redo put back the changed tiles byte for byte, and an entry holds only the tiles the stroke changed', async ({ page }) => {
  test.setTimeout(120_000);
  const result = await page.evaluate(() => window.harness.brushUndoFixture());
  expect(result.ok).toBe(true);
  expect(result.strokeChangedTiles).toBe(true);
  expect(result.undoSecondExact).toBe(true);
  expect(result.undoFirstExact).toBe(true);
  expect(result.redoFirstExact).toBe(true);
  expect(result.redoSecondExact).toBe(true);
  expect(result.layerValuesBack).toBe(true);
  expect(result.entryTileCount ?? 0).toBeGreaterThan(0);
  expect(result.entryTileCount ?? Infinity).toBeLessThanOrEqual(result.watchedTileCount ?? 0);
  expect(result.watchedTileCount ?? Infinity).toBeLessThan(6 * 13 * 13); // far fewer than a whole set of brush maps
});

for (const model of ['T-skarrik-21k.glb', 'kroot_elder_1model.glb']) {
  test(`R26 R27 ${model}: painting changes the bake but not the covered texels; resets bring back the default bake`, async ({ page }) => {
    test.setTimeout(300_000);
    const result = await page.evaluate((name) => window.harness.brushBakeFixture(name, 1024), model);
    expect(result.ok).toBe(true);
    expect(result.hashFreshBrush).toBe(result.hashDefault); // empty brush maps are the default blend
    for (const gain of result.gainsAtHit ?? []) expect(gain).toBeCloseTo(0.5, 2); // the stamps did write
    expect(result.hashPainted).not.toBe(result.hashDefault);
    expect(result.coveredPainted).toBe(result.coveredDefault); // R26
    expect(result.hashAfterOtherLayerReset).not.toBe(result.hashDefault); // layer 0 is still painted
    expect(result.hashAfterLayerReset).toBe(result.hashDefault); // R27 per layer, once both layers are reset
    expect(result.hashAfterGlobalReset).toBe(result.hashDefault); // R27 global
  });
}
