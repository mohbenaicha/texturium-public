import { Line, LineDashedMaterial, PerspectiveCamera, Scene, Vector3, type WebGLRenderer } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createAxisGuide } from '../../../src/meshEdit/view/axisGuide';

function setup() {
  const scene = new Scene();
  const invalidate = vi.fn();
  const guide = createAxisGuide({ scene, invalidate });
  const line = scene.children[0] as Line;
  const material = line.material as LineDashedMaterial;
  return { scene, invalidate, guide, line, material };
}

describe('createAxisGuide (mesh edit R15)', () => {
  it('mesh edit R15 shows nothing until an axis and a pivot are given', () => {
    const { line, guide } = setup();
    expect(line.visible).toBe(false);
    guide.update(null, new Vector3());
    expect(line.visible).toBe(false);
    guide.update('x', null);
    expect(line.visible).toBe(false);
  });

  it('mesh edit R15 draws a dotted line through the pivot along the chosen world axis, far past the model on both sides', () => {
    const { line, guide, material } = setup();
    guide.update('y', new Vector3(1, 2, 3));
    expect(line.visible).toBe(true);
    expect(line.position.toArray()).toEqual([1, 2, 3]);
    const positions = line.geometry.getAttribute('position');
    expect(positions.count).toBe(2);
    expect([positions.getX(0), positions.getZ(0), positions.getX(1), positions.getZ(1)].map(Math.abs)).toEqual([0, 0, 0, 0]);
    expect(positions.getY(0)).toBeLessThan(-1000);
    expect(positions.getY(1)).toBeGreaterThan(1000);
    expect(material).toBeInstanceOf(LineDashedMaterial);
  });

  it('mesh edit R15 colours the line per axis: X red, Y green, Z blue', () => {
    const { guide, material } = setup();
    guide.update('x', new Vector3());
    const red = material.color.getHex();
    guide.update('y', new Vector3());
    const green = material.color.getHex();
    guide.update('z', new Vector3());
    const blue = material.color.getHex();
    expect([red, green, blue]).toEqual([0xff3653, 0x8adb00, 0x2c8fff]);
  });

  it('mesh edit R15 hides the line again when the axis is cleared', () => {
    const { line, guide } = setup();
    guide.update('z', new Vector3());
    guide.update(null, new Vector3());
    expect(line.visible).toBe(false);
  });

  it('mesh edit R15 keeps the dots the same size on screen whatever the zoom', () => {
    const { line, guide, material } = setup();
    guide.update('x', new Vector3());
    const camera = new PerspectiveCamera();
    camera.position.set(0, 0, 10);
    line.onBeforeRender({} as WebGLRenderer, new Scene(), camera, line.geometry, material, null as never);
    const near = material.dashSize;
    camera.position.set(0, 0, 100);
    line.onBeforeRender({} as WebGLRenderer, new Scene(), camera, line.geometry, material, null as never);
    expect(material.dashSize / near).toBeCloseTo(10, 5);
  });

  it('mesh edit R15 removes the line from the scene on dispose', () => {
    const { scene, guide } = setup();
    guide.dispose();
    expect(scene.children).toHaveLength(0);
  });
});
