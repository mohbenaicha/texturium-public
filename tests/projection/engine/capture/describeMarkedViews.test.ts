import { describe, expect, it } from 'vitest';
import { describeMarkedViews, isMarkableView } from '../../../../src/projection/engine/capture/describeMarkedViews';
import type { TilePlacement } from '../../../../src/projection/engine/capture/layout/layoutTypes';
import { createCameraRecord } from '../../../support/fakeRenderer';

const placement = (cameraIndex: number, window: TilePlacement['window']): TilePlacement => ({
  cameraIndex,
  content: { x: 10, y: 20, w: 100, h: 50 },
  cropRect: window,
  trimRect: window,
  window,
  squarePx: 200,
});

describe('view-projection R1 describeMarkedViews', () => {
  it('R1 reads the axes and the visible part of the square from the windowed record camera', () => {
    const [view] = describeMarkedViews([createCameraRecord('core-0')], [placement(0, { x: 0.25, y: 0.5, w: 0.5, h: 0.25 })]);
    expect(view!.content).toEqual({ x: 10, y: 20, w: 100, h: 50 });
    expect(view!.right).toEqual([1, 0, 0]);
    expect(view!.up).toEqual([0, 1, 0]);
    expect(view!.across).toEqual([-0.5, 0.5]);
    expect(view!.down).toEqual([0, -0.5]);
  });

  it('bas-relief R10 a relief view gets no marks: no single world scale exists', () => {
    const relief = { ...createCameraRecord('core-0'), relief: { planeDistance: 1, shrinkPerUnit: 0.1 } };
    const views = describeMarkedViews([relief, createCameraRecord('core-1')], [placement(0, { x: 0, y: 0, w: 1, h: 1 }), placement(1, { x: 0, y: 0, w: 1, h: 1 })]);
    expect(views).toHaveLength(1);
  });

  it('R1 leaves aux views out', () => {
    const cameras = [createCameraRecord('aux-0', 'aux')];
    expect(describeMarkedViews(cameras, [placement(0, { x: 0, y: 0, w: 1, h: 1 })])).toEqual([]);
  });
});

describe('custom-cameras R23 which user views are marked', () => {
  const userView = (azimuthDeg: number) => {
    const angle = (azimuthDeg * Math.PI) / 180;
    return { ...createCameraRecord('core-0'), position: [3 * Math.sin(angle), 0, 3 * Math.cos(angle)] as [number, number, number], up: [0, 1, 0] as [number, number, number] };
  };

  it.each([0, 90, 0.9, 179.5])('custom-cameras R23 a view %s degrees round, within 1 degree of the axes, is marked', (azimuthDeg) => {
    expect(isMarkableView(userView(azimuthDeg))).toBe(true);
  });

  it.each([1.1, 45, 88])('custom-cameras R23 a view %s degrees round is not marked', (azimuthDeg) => {
    expect(isMarkableView(userView(azimuthDeg))).toBe(false);
    expect(describeMarkedViews([userView(azimuthDeg)], [placement(0, { x: 0, y: 0, w: 1, h: 1 })])).toEqual([]);
  });

  it('custom-cameras R23 a view from straight above is marked only when its up axis is a world axis too', () => {
    const top = { ...createCameraRecord('core-0'), position: [0, 3, 0] as [number, number, number], up: [0, 0, -1] as [number, number, number] };
    expect(isMarkableView(top)).toBe(true);
    expect(isMarkableView({ ...top, up: [Math.SQRT1_2, 0, -Math.SQRT1_2] })).toBe(false);
  });

  it('custom-cameras R23 a relief view is not marked whatever its axes', () => {
    expect(isMarkableView({ ...userView(0), relief: { planeDistance: 1, shrinkPerUnit: 0.1 } })).toBe(false);
  });
});
