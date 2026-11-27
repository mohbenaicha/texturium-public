import { BufferAttribute, BufferGeometry } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadModelAsset, type ModelAsset } from '../../src/viewport/loadModelAsset';
import { createModelGeometry } from '../../src/viewport/modelGeometry';
import { buildTriangleGlb } from './glbBuilder';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

async function setup() {
  const loaded = await loadModelAsset(buildTriangleGlb());
  if (!loaded.ok) throw new Error('the test model did not load');
  const asset: ModelAsset = loaded.value;
  const hooks = { onSwapping: vi.fn(), onRebuilt: vi.fn() };
  return { asset, hooks, geometry: createModelGeometry(hooks), drawn: () => asset.meshes[0]!.mesh.geometry };
}

function triangle(x: number): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([x, 0, 0, x + 1, 0, 0, x + 1, 1, 0]), 3));
  geometry.setIndex(new BufferAttribute(Uint32Array.from([0, 1, 2]), 1));
  return geometry;
}

describe('model geometry', () => {
  it('mesh edit R25 a swap says the old geometry is going, then that the new one is drawn, and gives the new box', async () => {
    const { asset, hooks, geometry, drawn } = await setup();
    const order: string[] = [];
    const replacement = triangle(4);
    hooks.onSwapping.mockImplementation(() => order.push(`swapping new=${drawn() === replacement}`));
    hooks.onRebuilt.mockImplementation(() => order.push(`rebuilt new=${drawn() === replacement}`));

    const box = geometry.replace(asset, [{ ordinal: 0, full: replacement, hidden: undefined }], 180);

    expect(order).toEqual(['swapping new=false', 'rebuilt new=true']);
    expect(box?.min.x).toBe(4);
    expect(asset.bounds.center.x).toBeCloseTo(4.5);
  });

  it('mesh edit R25 an unknown mesh gives null and calls nothing', async () => {
    const { asset, hooks, geometry, drawn } = await setup();
    const before = drawn();
    expect(geometry.replace(asset, [{ ordinal: 9, full: triangle(0), hidden: undefined }], 180)).toBeNull();
    expect(drawn()).toBe(before);
    expect(hooks.onSwapping).not.toHaveBeenCalled();
    expect(hooks.onRebuilt).not.toHaveBeenCalled();
  });

  it('mesh edit R2 while locked a request for smoothing does nothing; unlocked it applies and says so', async () => {
    const { asset, hooks, geometry, drawn } = await setup();
    const original = drawn();
    geometry.setLocked(true);
    geometry.requestSmoothing(asset, 30);
    vi.advanceTimersByTime(500);
    expect(drawn()).toBe(original);
    geometry.setLocked(false);
    geometry.requestSmoothing(asset, 30);
    vi.advanceTimersByTime(500);
    expect(drawn()).not.toBe(original);
    expect(hooks.onRebuilt).toHaveBeenCalledTimes(1);
    geometry.dispose(asset);
    expect(drawn()).toBe(original);
  });

  it('viewport-layout R14 smoothing a loaded model applies at once', async () => {
    const { asset, geometry, drawn } = await setup();
    const original = drawn();
    geometry.smooth(asset, 30);
    expect(drawn()).not.toBe(original);
  });
});
