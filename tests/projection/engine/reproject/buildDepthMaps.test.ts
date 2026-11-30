import { BufferAttribute, BufferGeometry, Vector3, type Camera, type Mesh, type Scene, type ShaderMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { AllocationLedger } from '../../../../src/projection/engine/budget/allocationLedger';
import { buildDepthMaps } from '../../../../src/projection/engine/reproject/buildDepthMaps';
import { createCameraRecord, createFakeRenderer } from '../../../support/fakeRenderer';

const SIZE = 8;

function triangle(): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  return geometry;
}

describe('buildDepthMaps', () => {
  it('R14 refuses to build depth maps when the graphics context is lost', () => {
    const { renderer, renderCalls } = createFakeRenderer({ contextLost: true });
    const result = buildDepthMaps(renderer, triangle(), [createCameraRecord('core-0')], SIZE, new AllocationLedger());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('context-lost');
    expect(renderCalls()).toBe(0);
  });

  it('R37 without float render targets the depth is read back from 8-bit channels and unpacked to the same values', () => {
    // Each pixel: depth 0.5 is the 24-bit integer 8388608 = bytes (128, 0, 0); a cleared pixel is white (255, 255, 255) = 1.
    const fillPixels = (buffer: ArrayBufferView): void => {
      const bytes = new Uint8Array(buffer.buffer);
      for (let i = 0; i < bytes.length; i += 4) bytes.set(i < 4 * 8 ? [128, 0, 0, 255] : [255, 255, 255, 255], i);
    };
    const { renderer } = createFakeRenderer({ floatTargets: false, fillPixels });
    const ledger = new AllocationLedger();
    const result = buildDepthMaps(renderer, triangle(), [createCameraRecord('core-0')], SIZE, ledger);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [layer] = result.value.layers;
    expect(layer![0]).toBeCloseTo(0.5, 6);
    expect(layer![SIZE * SIZE - 1]).toBe(1);
    expect(ledger.entries().map((entry) => entry.name)).toEqual(['depth maps']);
    expect(ledger.peakBytes).toBeGreaterThanOrEqual(SIZE * SIZE * (4 + 4)); // the RGBA8 target (4 bytes per texel) and its depth buffer
  });

  it('R35 the ledger peak includes the transient float render target and only the depth maps stay afterwards', () => {
    const { renderer } = createFakeRenderer();
    const ledger = new AllocationLedger();
    const result = buildDepthMaps(renderer, triangle(), [createCameraRecord('core-0'), createCameraRecord('core-1')], SIZE, ledger);
    expect(result.ok).toBe(true);
    const depthBytes = 2 * SIZE * SIZE * 4;
    expect(ledger.entries().map((entry) => entry.name)).toEqual(['depth maps']);
    expect(ledger.totalBytes).toBe(depthBytes);
    expect(ledger.peakBytes).toBeGreaterThanOrEqual(SIZE * SIZE * (16 + 4)); // the RGBA32F target (16 bytes per texel) and its 24-bit depth buffer
  });

  it('view-projection R3 renders each layer with the view basis of its record', () => {
    const { renderer } = createFakeRenderer();
    const seen: { position: number[]; forward: number[]; near: number; far: number; camera: number[] }[] = [];
    const render = renderer.render.bind(renderer);
    renderer.render = ((scene: Scene, camera: Camera) => {
      const { uniforms } = (scene.children[0] as Mesh).material as ShaderMaterial;
      seen.push({
        position: uniforms['uPos']!.value.toArray(),
        forward: uniforms['uFwd']!.value.toArray(),
        near: uniforms['uNear']!.value,
        far: uniforms['uFar']!.value,
        camera: camera.position.toArray(),
      });
      render(scene, camera);
    }) as typeof renderer.render;
    const above = { ...createCameraRecord('core-4'), elevationDeg: 90, position: [0, 3, 0] as [number, number, number] };
    expect(buildDepthMaps(renderer, triangle(), [createCameraRecord('core-0'), above], SIZE, new AllocationLedger()).ok).toBe(true);
    expect(seen).toHaveLength(2);
    expect(seen[0]).toMatchObject({ position: [0, 0, 3], near: 1, far: 5, camera: [0, 0, 3] });
    expect(new Vector3(...seen[0]!.forward).distanceTo(new Vector3(0, 0, -1))).toBeCloseTo(0, 12);
    expect(new Vector3(...seen[1]!.forward).distanceTo(new Vector3(0, -1, 0))).toBeCloseTo(0, 12);
  });

  it('custom R22 a skipped layer is not rendered and stays cleared to background, the others are built as usual', () => {
    const { renderer, renderCalls } = createFakeRenderer({ fillPixels: (buffer) => new Float32Array(buffer.buffer).fill(0.25) });
    const result = buildDepthMaps(renderer, triangle(), [createCameraRecord('core-0'), createCameraRecord('core-1'), createCameraRecord('core-2')], SIZE, new AllocationLedger(), {}, 'depth maps', 'float-target', [false, true, false]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(renderCalls()).toBe(2);
    expect(result.value.layers).toHaveLength(3);
    expect(result.value.layers[0]![0]).toBeCloseTo(0.25, 6);
    expect(result.value.layers[1]!.every((depth) => depth === 1)).toBe(true);
    expect(result.value.layers[2]![0]).toBeCloseTo(0.25, 6);
  });

  it('R35 a failed render leaves nothing tracked in the ledger', () => {
    const { renderer } = createFakeRenderer({ throwOnRender: 1 });
    const ledger = new AllocationLedger();
    expect(() => buildDepthMaps(renderer, triangle(), [createCameraRecord('core-0')], SIZE, ledger)).toThrow();
    expect(ledger.entries()).toHaveLength(0);
  });
});
