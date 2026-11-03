import { BufferGeometry, Float32BufferAttribute, Line, LineDashedMaterial, type Scene, type Vector3 } from 'three';
import type { TransformAxis } from '../model/keyboardTransform';

export interface AxisGuide {
  update(axis: TransformAxis, pivot: Vector3 | null): void; // the dotted line for the chosen axis through the pivot; hidden without an axis or a pivot
  dispose(): void;
}

interface AxisGuideOptions {
  scene: Scene;
  invalidate(): void;
}

// The colours of three's transform gizmo, so the line matches the handle of its axis.
const AXIS_COLOURS = { x: 0xff3653, y: 0x8adb00, z: 0x2c8fff } as const;
const AXIS_DIRECTIONS = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as const;
const HALF_LENGTH = 1e4; // far past any model, so the line leaves the viewport on both sides (larger would blur the dots: the dash pattern counts distance in 32-bit floats)
const DOT_SHARE = 0.006; // dot and gap, as a share of the distance from the camera to the pivot: the dots keep their size on screen

/** R15: a dotted line through the pivot along the world axis a keyboard transform is limited to, drawn over the model. */
export function createAxisGuide({ scene, invalidate }: AxisGuideOptions): AxisGuide {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3));
  const material = new LineDashedMaterial({ color: AXIS_COLOURS.x, dashSize: 1, gapSize: 1, depthTest: false, transparent: true, toneMapped: false });
  const line = new Line(geometry, material);
  line.visible = false;
  line.frustumCulled = false;
  line.renderOrder = 10;
  line.onBeforeRender = (_renderer, _scene, camera) => {
    const dot = camera.position.distanceTo(line.position) * DOT_SHARE;
    material.dashSize = dot;
    material.gapSize = dot;
  };
  scene.add(line);

  return {
    update(axis, pivot) {
      const wasVisible = line.visible;
      line.visible = axis !== null && pivot !== null;
      if (axis !== null && pivot !== null) {
        const [x, y, z] = AXIS_DIRECTIONS[axis];
        geometry.setAttribute('position', new Float32BufferAttribute([-x * HALF_LENGTH, -y * HALF_LENGTH, -z * HALF_LENGTH, x * HALF_LENGTH, y * HALF_LENGTH, z * HALF_LENGTH], 3));
        line.computeLineDistances();
        line.position.copy(pivot);
        material.color.setHex(AXIS_COLOURS[axis]);
      }
      if (line.visible || wasVisible) invalidate();
    },
    dispose() {
      line.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}
