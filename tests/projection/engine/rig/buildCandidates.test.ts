import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { buildCandidates } from '../../../../src/projection/engine/rig/buildCandidates';

const bounds = { center: new Vector3(1, 2, 3), radius: 2 };

describe('buildCandidates', () => {
  it('R4 the six core cameras sit at the specified azimuth and elevation, in layer order', () => {
    const core = buildCandidates(bounds, false).slice(0, 6);
    expect(core.map((c) => [c.azimuthDeg, c.elevationDeg])).toEqual([
      [0, 0],
      [90, 0],
      [180, 0],
      [270, 0],
      [0, 90],
      [0, -90],
    ]);
    expect(core.map((c) => c.layerIndex)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(core.every((c) => c.role === 'core')).toBe(true);
  });

  it('R4 core cameras look at the model centre along their direction and enclose the bounding sphere', () => {
    const core = buildCandidates(bounds, false).slice(0, 6);
    for (const camera of core) {
      const toCentre = bounds.center.clone().sub(camera.position).normalize();
      expect(toCentre.distanceTo(camera.direction.clone().negate())).toBeLessThan(1e-6);
      expect(camera.half).toBeGreaterThanOrEqual(bounds.radius);
      expect(camera.far).toBeGreaterThan(camera.near);
    }
    expect(core[0]!.direction.toArray()).toEqual([0, 0, 1]);
    expect(core[1]!.direction.x).toBeCloseTo(1, 6);
  });

  it('R4 right and up axes are unit length and perpendicular to the view direction', () => {
    for (const camera of buildCandidates(bounds, false)) {
      expect(camera.right.length()).toBeCloseTo(1, 6);
      expect(camera.up.length()).toBeCloseTo(1, 6);
      expect(Math.abs(camera.right.dot(camera.direction))).toBeLessThan(1e-6);
      expect(Math.abs(camera.up.dot(camera.direction))).toBeLessThan(1e-6);
      expect(Math.abs(camera.right.dot(camera.up))).toBeLessThan(1e-6);
    }
  });

  it('R5 candidates are the six core views plus 24 ring views at +-20 degrees every 30', () => {
    const list = buildCandidates(bounds, false);
    expect(list).toHaveLength(30);
    const ring = list.slice(6);
    expect(ring.filter((c) => c.elevationDeg === 20)).toHaveLength(12);
    expect(ring.filter((c) => c.elevationDeg === -20)).toHaveLength(12);
    expect(ring.filter((c) => c.elevationDeg === 20).map((c) => c.azimuthDeg)).toEqual(
      Array.from({ length: 12 }, (_, i) => i * 30),
    );
  });

  it('R5 extraCandidates adds +-45 every 30 and +-65 every 60 degrees (66 in total)', () => {
    const list = buildCandidates(bounds, true);
    expect(list).toHaveLength(66);
    const extra = list.slice(30);
    expect(extra.filter((c) => Math.abs(c.elevationDeg) === 45)).toHaveLength(24);
    expect(extra.filter((c) => Math.abs(c.elevationDeg) === 65)).toHaveLength(12);
  });

  it('R8 only the six core cameras carry the core role; every ring candidate is aux with no layer', () => {
    const list = buildCandidates(bounds, true);
    expect(list.slice(6).every((c) => c.role === 'aux' && c.layerIndex === undefined)).toBe(true);
  });
});
