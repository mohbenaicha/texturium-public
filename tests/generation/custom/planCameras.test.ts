import { describe, expect, it } from 'vitest';
import { listPlanCameras } from '../../../src/generation/custom/planCameras';
import type { CustomPlanRecord, UserCameraRecord } from '../../../src/generation/custom/planTypes';

const camera = (azimuthDeg: number, elevationDeg = 0): UserCameraRecord => ({ azimuthDeg, elevationDeg, halfInRadii: 1, rightInRadii: 0, upInRadii: 0 });
const planOf = (userCameras?: UserCameraRecord[]): CustomPlanRecord => ({ sheets: [], aux: null, ...(userCameras ? { userCameras } : {}) });
const promptNames = (...cameras: UserCameraRecord[]) => listPlanCameras(planOf(cameras)).map((entry) => entry.promptName);

describe('listPlanCameras (custom-cameras R3)', () => {
  it('custom-cameras R3 without user cameras label and prompt name are the six canonical names', () => {
    const names = ['Front', 'Right', 'Back', 'Left', 'Top', 'Bottom'];
    expect(listPlanCameras(planOf())).toEqual(names.map((name) => ({ label: name, promptName: name })));
  });

  it('custom-cameras R3 user cameras are labelled Camera N from 1', () => {
    expect(listPlanCameras(planOf([camera(0), camera(90)])).map((entry) => entry.label)).toEqual(['Camera 1', 'Camera 2']);
  });

  it('custom-cameras R3 the side is the nearest multiple of 45 degrees', () => {
    const sides = ['front', 'front-right', 'right', 'back-right', 'back', 'back-left', 'left', 'front-left'];
    sides.forEach((side, step) => expect(promptNames(camera(step * 45 + 10)), side).toEqual([side]));
  });

  it('custom-cameras R3 a tie goes to the higher multiple, and the azimuth wraps at 360', () => {
    expect(promptNames(camera(22.5))).toEqual(['front-right']);
    expect(promptNames(camera(22.4))).toEqual(['front']);
    expect(promptNames(camera(-22.5))).toEqual(['front']);
    expect(promptNames(camera(-90))).toEqual(['left']);
    expect(promptNames(camera(450))).toEqual(['right']);
    expect(promptNames(camera(-725))).toEqual(['front']);
  });

  it('custom-cameras R3 elevation past 30 adds from above or below, past 80 it is top or bottom', () => {
    expect(promptNames(camera(90, 30))).toEqual(['right']);
    expect(promptNames(camera(90, 30.1))).toEqual(['right, from above']);
    expect(promptNames(camera(90, -30.1))).toEqual(['right, from below']);
    expect(promptNames(camera(90, 80))).toEqual(['right, from above']);
    expect(promptNames(camera(90, 80.1))).toEqual(['top']);
    expect(promptNames(camera(90, -80.1))).toEqual(['bottom']);
  });

  it('custom-cameras R3 a name used again is numbered in list order', () => {
    expect(promptNames(camera(0), camera(90), camera(5), camera(-5), camera(95))).toEqual(['front', 'right', 'front (2)', 'front (3)', 'right (2)']);
  });
});
