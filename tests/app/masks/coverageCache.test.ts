import { describe, expect, it, vi } from 'vitest';
import { createCoverageCache } from '../../../src/app/masks/coverageCache';
import { rasterizeIslandCoverage } from '../../../src/uvCoverage/rasterizeIslandCoverage';
import { makeIslandMesh } from '../../support/maskBakeFixtures';

const SIZE = 64;

function harness() {
  const mesh = makeIslandMesh(4);
  const readMesh = vi.fn(() => mesh);
  return { mesh, readMesh, cache: createCoverageCache() };
}

describe('coverage cache (mask-bake-session R3)', () => {
  it('mask-bake-session R3 the second request at the same model object and size does not read the mesh or rasterise again', () => {
    const { cache, readMesh } = harness();
    const model = {};
    const first = cache.coverageFor(model, SIZE, readMesh);
    const second = cache.coverageFor(model, SIZE, readMesh);
    expect(second).toBe(first);
    expect(readMesh).toHaveBeenCalledTimes(1);
  });

  it('mask-bake-session R3 the cached bytes equal a fresh rasterisation', () => {
    const { cache, readMesh, mesh } = harness();
    const got = cache.coverageFor({}, SIZE, readMesh);
    expect(Array.from(got ?? [])).toEqual(Array.from(rasterizeIslandCoverage(mesh, SIZE)));
  });

  it('mask-bake-session R3 a new model object makes a new entry', () => {
    const { cache, readMesh } = harness();
    cache.coverageFor({}, SIZE, readMesh);
    cache.coverageFor({}, SIZE, readMesh);
    expect(readMesh).toHaveBeenCalledTimes(2);
  });

  it('mask-bake-session R3 a new size makes a new entry and drops the old one', () => {
    const { cache, readMesh } = harness();
    const model = {};
    cache.coverageFor(model, SIZE, readMesh);
    cache.coverageFor(model, SIZE * 2, readMesh);
    cache.coverageFor(model, SIZE, readMesh);
    expect(readMesh).toHaveBeenCalledTimes(3);
  });

  it('mask-bake-session R3 dispose drops the entry', () => {
    const { cache, readMesh } = harness();
    const model = {};
    cache.coverageFor(model, SIZE, readMesh);
    cache.dispose();
    cache.coverageFor(model, SIZE, readMesh);
    expect(readMesh).toHaveBeenCalledTimes(2);
  });

  it('mask-bake-session R3 a model with no UV layout gives none, and no model gives none', () => {
    const { cache } = harness();
    expect(cache.coverageFor({}, SIZE, () => null)).toBeNull();
    expect(cache.coverageFor(null, SIZE, () => makeIslandMesh(2))).toBeNull();
  });
});
