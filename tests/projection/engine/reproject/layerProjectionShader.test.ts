// Reads source files: the view mapping must have one owner (view-projection R4, R5).
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LAYER_PROJECTION_GLSL } from '../../../../src/projection/engine/reproject/layerProjectionShader';

const SOURCE_ROOT = path.resolve(import.meta.dirname, '../../../../src');
const OWNER = 'projection/engine/reproject/shaders/viewProjection.glsl';
const INDEXED_VIEW_UNIFORM = /\bu(?:Pos|Right|Up|Fwd|Half|Near|Far|Plane|Shrink)\[/;

const read = (relative: string): string => readFileSync(path.join(SOURCE_ROOT, relative), 'utf8');
const sources = readdirSync(SOURCE_ROOT, { recursive: true, encoding: 'utf8' })
  .map((name) => name.replaceAll('\\', '/'))
  .filter((name) => /\.(glsl|ts|tsx)$/.test(name));

describe('view-projection R4 one owner of the per-view uniforms', () => {
  it('R4 no other shader source indexes them', () => {
    const offenders = sources.filter((name) => name !== OWNER && INDEXED_VIEW_UNIFORM.test(read(name)));
    expect(offenders).toEqual([]);
  });

  it('R4 the owner declares all of them (bas-relief R6 adds the two relief numbers)', () => {
    const owner = read(OWNER);
    for (const name of ['uPos', 'uRight', 'uUp', 'uFwd', 'uHalf', 'uNear', 'uFar', 'uPlane', 'uShrink']) {
      expect(owner).toMatch(new RegExp(`uniform \\w+ ${name}\\[6\\];`));
    }
  });
});

describe('view-projection R5 one composed source', () => {
  it('R5 puts the view chunk before the layer projection that uses it', () => {
    expect(LAYER_PROJECTION_GLSL.indexOf('vec2 viewImagePosition')).toBeGreaterThanOrEqual(0);
    expect(LAYER_PROJECTION_GLSL.indexOf('vec2 viewImagePosition')).toBeLessThan(LAYER_PROJECTION_GLSL.indexOf('bool layerSees'));
  });

  it('R5 is what the four projecting materials use', () => {
    const materials = [
      'projection/engine/reproject/liveBlendMaterial.ts',
      'projection/engine/reproject/uvPassMaterial.ts',
      'projection/engine/reproject/layerCoverageMaterial.ts',
      'projection/engine/weights/stampBrush.ts',
    ];
    for (const material of materials) expect(read(material), material).toContain('${LAYER_PROJECTION_GLSL}');
  });

  it('R5 is the only importer of the two chunks', () => {
    const importers = sources.filter((name) => /(?:layer|view)Projection\.glsl\?raw/.test(read(name)));
    expect(importers).toEqual(['projection/engine/reproject/layerProjectionShader.ts']);
  });
});
