import { Object3D, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { buildUserViews } from '../../../../src/projection/engine/rig/buildUserViews';
import type { UserViewRecord } from '../../../../src/projection/engine/rig/rigTypes';

const bounds = { center: new Vector3(1, 2, 3), radius: 2 };
const view = (patch: Partial<UserViewRecord> = {}): UserViewRecord => ({ azimuthDeg: 30, elevationDeg: 20, halfInRadii: 0.5, rightInRadii: 0.25, upInRadii: -0.1, ...patch });
const directionOf = (azimuthDeg: number, elevationDeg: number): Vector3 => {
  const [azimuth, elevation] = [(azimuthDeg * Math.PI) / 180, (elevationDeg * Math.PI) / 180];
  return new Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
};

describe('buildUserViews (custom-cameras)', () => {
  it('custom-cameras R8 view i is core slot i, named Camera i+1, looking from its angles', () => {
    const [first, second] = buildUserViews(bounds, [view(), view({ azimuthDeg: 200, elevationDeg: -35 })]);
    expect([first!.name, first!.role, first!.layerIndex]).toEqual(['Camera 1', 'core', 0]);
    expect([second!.name, second!.role, second!.layerIndex]).toEqual(['Camera 2', 'core', 1]);
    expect(second!.direction.distanceTo(directionOf(200, -35))).toBeLessThan(1e-9);
    expect([second!.azimuthDeg, second!.elevationDeg]).toEqual([200, -35]);
  });

  it('custom-cameras R8 the framed square is offset from the model centre and sized in radii, camera and target on its axis', () => {
    const [built] = buildUserViews(bounds, [view()]);
    const offset = built!.target.clone().sub(bounds.center);
    expect(offset.dot(built!.right)).toBeCloseTo(0.25 * 2, 9);
    expect(offset.dot(built!.up)).toBeCloseTo(-0.1 * 2, 9);
    expect(offset.dot(built!.direction)).toBeCloseTo(0, 9);
    expect(built!.half).toBeCloseTo(0.5 * 2, 12);
    const axis = built!.position.clone().sub(built!.target);
    expect(axis.clone().normalize().distanceTo(built!.direction)).toBeLessThan(1e-9);
    expect([built!.near, built!.far]).toEqual([axis.length() - 2 * 1.1, axis.length() + 2 * 1.1].map((value) => expect.closeTo(value, 9)));
  });

  it('custom-cameras R8 the slots no view fills copy view 1 under their own layer, named Unused', () => {
    const built = buildUserViews(bounds, [view(), view({ azimuthDeg: 90 })]);
    expect(built).toHaveLength(6);
    expect(built.map((candidate) => candidate.layerIndex)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(built.slice(2).map((candidate) => candidate.name)).toEqual(['Unused', 'Unused', 'Unused', 'Unused']);
    for (const padded of built.slice(2)) {
      expect(padded.target.toArray()).toEqual(built[0]!.target.toArray());
      expect([padded.azimuthDeg, padded.half, padded.role]).toEqual([30, built[0]!.half, 'core']);
    }
  });

  it('custom-cameras R9 the up axis is the orbit viewport up, near the poles too', () => {
    for (const elevationDeg of [-89.99, -85, 0, 85, 89.99]) {
      const [built] = buildUserViews(bounds, [view({ azimuthDeg: 40, elevationDeg })]);
      const orbit: Object3D = new PerspectiveCamera();
      orbit.position.copy(directionOf(40, elevationDeg));
      orbit.lookAt(0, 0, 0);
      orbit.updateMatrixWorld(true);
      const orbitUp = new Vector3().setFromMatrixColumn(orbit.matrixWorld, 1);
      expect(built!.up.distanceTo(orbitUp), String(elevationDeg)).toBeLessThan(1e-6);
      expect(built!.up.dot(built!.direction), String(elevationDeg)).toBeCloseTo(0, 9);
    }
  });

  it('custom-cameras R9 every slot records its up axis and R10 keeps to its square', () => {
    for (const candidate of buildUserViews(bounds, [view()])) {
      expect(candidate.recordsUp).toBe(true);
      expect(candidate.framed).toBe(true);
    }
  });
});
