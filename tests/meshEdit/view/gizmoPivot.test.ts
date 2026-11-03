// @vitest-environment jsdom
import { Object3D, PerspectiveCamera, Scene, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createGizmoPivot } from '../../../src/meshEdit/view/gizmoPivot';

function setup(selected: number[]) {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const canvas = document.createElement('canvas');
  const session = {
    pivot: () => new Vector3(),
    isTransforming: () => false,
    beginTransform: vi.fn(),
    previewTransform: vi.fn(),
    commitTransform: vi.fn(),
    selection: () => new Set(selected),
  };
  const gizmo = createGizmoPivot({ scene, camera: () => camera, canvas, session, setCameraEnabled: vi.fn(), invalidate: vi.fn() });
  const helper = scene.children.find((child: Object3D) => (child as { isTransformControlsRoot?: boolean }).isTransformControlsRoot === true)!;
  return { gizmo, helper };
}

describe('createGizmoPivot (mesh edit R14, R15)', () => {
  it('mesh edit R14 shows the gizmo when something is selected and hides it when nothing is', () => {
    const shown = setup([1]);
    shown.gizmo.sync(true);
    expect(shown.helper.visible).toBe(true);
    const empty = setup([]);
    empty.gizmo.sync(true);
    expect(empty.helper.visible).toBe(false);
  });

  it('mesh edit R15 keeps the gizmo visible while a keyboard transform runs', () => {
    const { gizmo, helper } = setup([1]);
    gizmo.sync(true);
    gizmo.sync(false);
    expect(helper.visible).toBe(true);
  });

  it('mesh edit R15 the gizmo takes no input while a keyboard transform runs', () => {
    const { gizmo } = setup([1]);
    gizmo.sync(false);
    expect(gizmo.isHot()).toBe(false);
  });

  it('mesh edit R15 still hides the gizmo with nothing selected while a keyboard transform runs', () => {
    const { gizmo, helper } = setup([]);
    gizmo.sync(false);
    expect(helper.visible).toBe(false);
  });
});
