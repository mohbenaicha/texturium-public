import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { checkUvOverlap } from '../../../../src/projection/engine/model/checkUvOverlap';
import { loadModel } from '../../../../src/projection/engine/model/loadModel';
import type { LoadedModel } from '../../../../src/projection/engine/model/modelTypes';
import { readFixtureModel } from '../../../support/readFixtureModel';

// Each island is a separate triangle (own vertices) given by three UV points.
type UvTriangle = [number, number, number, number, number, number];

function modelFromUvTriangles(triangles: UvTriangle[], withUvs = true): LoadedModel {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  triangles.forEach((uv, triangle) => {
    // 3D triangles are all counter-clockwise seen from +Z, placed side by side
    positions.push(triangle * 2, 0, 0, triangle * 2 + 1, 0, 0, triangle * 2, 1, 0);
    uvs.push(...uv);
    indices.push(triangle * 3, triangle * 3 + 1, triangle * 3 + 2);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  if (withUvs) geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geometry.setIndex(indices);
  return {
    geometry,
    meshRecord: {
      id: 'synthetic',
      name: 'synthetic',
      vertexCount: positions.length / 3,
      triangleCount: triangles.length,
      uvSource: withUvs ? 'file' : 'none',
    },
    bounds: { center: new Vector3(), radius: 1 },
  };
}

// counter-clockwise in UV (positive area), a quarter of the lower-left half of the square
const leftTriangle: UvTriangle = [0.05, 0.05, 0.45, 0.05, 0.05, 0.45];
const rightTriangle: UvTriangle = [0.55, 0.05, 0.95, 0.05, 0.55, 0.45];
const upperTriangle: UvTriangle = [0.05, 0.55, 0.45, 0.55, 0.05, 0.95];

function mirrored(triangle: UvTriangle): UvTriangle {
  // same shape with two corners swapped: negative UV area
  return [triangle[0], triangle[1], triangle[4], triangle[5], triangle[2], triangle[3]];
}

describe('checkUvOverlap', () => {
  it('R48 reports nothing for separate, consistently oriented islands', () => {
    const report = checkUvOverlap(modelFromUvTriangles([leftTriangle, rightTriangle, upperTriangle]));
    expect(report.overlappingAreaPct).toBe(0);
    expect(report.mirroredIslands).toBe(0);
    expect(report.warnings).toEqual([]);
  });

  it('R48 warns with a nonzero percentage when two islands lie on top of each other', () => {
    const report = checkUvOverlap(modelFromUvTriangles([leftTriangle, leftTriangle, rightTriangle]));
    // the used area is two triangles' worth (the stack counts once); the stack is half of it
    expect(report.overlappingAreaPct).toBeGreaterThan(45);
    expect(report.overlappingAreaPct).toBeLessThan(55);
    expect(report.warnings.length).toBeGreaterThan(0);
    expect(report.warnings.join(' ')).toMatch(/\d+(\.\d+)?%/);
  });

  it('R48 reports a partial overlap with a smaller percentage than a full stack', () => {
    const shifted: UvTriangle = [0.25, 0.05, 0.65, 0.05, 0.25, 0.45];
    const partial = checkUvOverlap(modelFromUvTriangles([leftTriangle, shifted]));
    const full = checkUvOverlap(modelFromUvTriangles([leftTriangle, leftTriangle]));
    expect(partial.overlappingAreaPct).toBeGreaterThan(0);
    expect(partial.overlappingAreaPct).toBeLessThan(full.overlappingAreaPct);
  });

  it('R48 counts a mirrored island and warns about it', () => {
    const report = checkUvOverlap(modelFromUvTriangles([leftTriangle, rightTriangle, mirrored(upperTriangle)]));
    expect(report.mirroredIslands).toBe(1);
    expect(report.overlappingAreaPct).toBe(0);
    expect(report.warnings.join(' ')).toMatch(/mirror/i);
  });

  it('R48 does not call islands mirrored when the whole model is flipped the same way', () => {
    const report = checkUvOverlap(
      modelFromUvTriangles([mirrored(leftTriangle), mirrored(rightTriangle), mirrored(upperTriangle)]),
    );
    expect(report.mirroredIslands).toBe(0);
    expect(report.warnings).toEqual([]);
  });

  it('R48 treats triangles that share vertices as one island, not as an overlap', () => {
    // a quad made of two triangles sharing an edge: indexed, one island
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3));
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0.1, 0.1, 0.9, 0.1, 0.9, 0.9, 0.1, 0.9]), 2));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const model: LoadedModel = {
      geometry,
      meshRecord: { id: 'q', name: 'q', vertexCount: 4, triangleCount: 2, uvSource: 'file' },
      bounds: { center: new Vector3(), radius: 1 },
    };
    const report = checkUvOverlap(model);
    expect(report.overlappingAreaPct).toBe(0);
    expect(report.warnings).toEqual([]);
  });

  it('R48 returns an empty report for a model without UVs', () => {
    const report = checkUvOverlap(modelFromUvTriangles([leftTriangle], false));
    expect(report).toEqual({ overlappingAreaPct: 0, mirroredIslands: 0, warnings: [] });
  });

  it('R48 finds no problem in the validation model that ships its own UVs', async () => {
    const loaded = await loadModel(readFixtureModel('kroot_elder_1model'));
    if (!loaded.ok) throw new Error('load failed');
    const report = checkUvOverlap(loaded.value);
    expect(report.mirroredIslands).toBe(0);
    expect(report.overlappingAreaPct).toBeLessThan(0.5);
    expect(report.warnings).toEqual([]);
  });
});
