import { describe, expect, it } from 'vitest';
import { orthographicCameraFromRecord } from '../../../../src/projection/engine/rig/orthographicCameraFromRecord';
import { createCameraRecord } from '../../../support/fakeRenderer';

describe('orthographicCameraFromRecord', () => {
  it('TestR49_without_a_window_the_camera_sees_the_whole_square_frustum', () => {
    const camera = orthographicCameraFromRecord(createCameraRecord('core-0'));
    expect([camera.left, camera.right, camera.top, camera.bottom]).toEqual([-1, 1, 1, -1]);
  });

  it('TestR49_a_window_is_a_part_of_the_square_with_the_origin_at_the_top_left', () => {
    // Half the width from the left, the lower half of the height.
    const camera = orthographicCameraFromRecord(createCameraRecord('core-0'), { x: 0, y: 0.5, w: 0.5, h: 0.5 });
    expect([camera.left, camera.right, camera.top, camera.bottom]).toEqual([-1, 0, 0, -1]);
  });

  it('TestR49_a_window_keeps_the_scale_of_the_square_so_a_quarter_window_is_a_quarter_of_the_extent', () => {
    const record = createCameraRecord('core-0');
    const camera = orthographicCameraFromRecord(record, { x: 0.25, y: 0.25, w: 0.5, h: 0.25 });
    expect(camera.right - camera.left).toBeCloseTo(1, 12);
    expect(camera.top - camera.bottom).toBeCloseTo(0.5, 12);
  });

  it('TestR49_a_window_leaves_the_position_and_the_depth_range_alone', () => {
    const record = createCameraRecord('core-0');
    const full = orthographicCameraFromRecord(record);
    const part = orthographicCameraFromRecord(record, { x: 0.1, y: 0.2, w: 0.3, h: 0.4 });
    expect(part.position.toArray()).toEqual(full.position.toArray());
    expect([part.near, part.far]).toEqual([full.near, full.far]);
  });
});
