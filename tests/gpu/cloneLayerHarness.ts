import { DataTexture, Mesh, NearestFilter, NoBlending, NoColorSpace, OrthographicCamera, PlaneGeometry, RedFormat, RGBAFormat, Scene, ShaderMaterial, UnsignedByteType, WebGLRenderer, WebGLRenderTarget, type Texture } from 'three';
import { createStampPainter, type StampPainter } from '../../src/materialgen/compositing/gpu/createStampPainter';
import { createCloneLayer } from '../../src/materialgen/compositing/clone/gpu/createCloneLayer';
import { createEdgeFade } from '../../src/materialgen/compositing/clone/gpu/createEdgeFade';
import { createHighlightMask } from '../../src/materialgen/compositing/clone/gpu/createHighlightMask';
import { createLayerBaker } from '../../src/materialgen/compositing/clone/gpu/createLayerBaker';
import { placementKinds } from '../../src/materialgen/compositing/clone/plan/placementKinds';
import type { Placement } from '../../src/materialgen/compositing/clone/plan/placement';
import { buildAtlas, COLOUR_ONLY, GRID, noise, SIDE, stamp, type Bytes } from './paintStampsHarness';

// Clone T3 (specs/materialgen/clone/architecture.md C4): the highlight mask, the edge fade, the layer capture and the bake on real WebGL2.

const opaque = (seed: number): Bytes => { const out = noise(SIDE * SIDE * 4, seed); for (let index = 3; index < out.length; index += 4) out[index] = 255; return out; };
// a gentle normal map, in picture order: x and y lean by up to +-0.3, z stays well above the floor
const leaning = (): Bytes => {
  const out = new Uint8Array(SIDE * SIDE * 4);
  for (let row = 0; row < SIDE; row += 1) for (let x = 0; x < SIDE; x += 1) out.set([108 + (x % 40), 108 + (row % 40), 230, 255], (row * SIDE + x) * 4);
  return out;
};
const constantNormal = (r: number, g: number, b: number): Bytes => { const out = new Uint8Array(SIDE * SIDE * 4); for (let index = 0; index < SIDE * SIDE; index += 1) out.set([r, g, b, 255], index * 4); return out; };
const normalised = (bytes: readonly number[]): number[] => {
  const v = [bytes[0]! / 127.5 - 1, bytes[1]! / 127.5 - 1, Math.max(bytes[2]! / 127.5 - 1, 0.05)];
  const length = Math.hypot(...v);
  return v.map((component) => Math.round(((component / length) * 0.5 + 0.5) * 255));
};
const SOURCE = { x: 32, y: 32, w: 64, h: 64 };

export async function cloneLayerFixture() {
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas'), antialias: false, alpha: false });
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const atlas = buildAtlas();
  const make = (maps: Record<string, Bytes>, normalDirection: 'opengl' | 'directx' = 'opengl'): StampPainter => createStampPainter(renderer, { side: SIDE, atlas, grid: GRID, maps, normalDirection });
  const fullMaps = (): Record<string, Bytes> => ({ albedo: opaque(1), orm: opaque(2), height: noise(SIDE * SIDE, 3), normal: leaning() });
  const white = (w: number, h: number): Texture => { const t = new DataTexture(new Uint8Array(w * h).fill(255), w, h, RedFormat, UnsignedByteType); t.minFilter = NearestFilter; t.magFilter = NearestFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t; };
  const baker = createLayerBaker(renderer);
  const place = (painter: StampPainter, rect: typeof SOURCE, placement: Placement, strength = 1, fadeOf: Texture | null = null) => {
    const layer = createCloneLayer(renderer, painter, rect);
    const kinds = placementKinds({ height: painter.hasMap('height'), normal: painter.hasMap('normal') });
    painter.ensureTargets(kinds);
    const fade = fadeOf ?? white(rect.w, rect.h);
    baker.bake({ painter, layer, fade, placement, strength, kinds });
    painter.recomposeNormal({ x0: 0, y0: 0, x1: SIDE, y1: SIDE });
    return { layer, kinds, fade };
  };
  const at = (bytes: Uint8Array, channels: number, x: number, textureRow: number): number[] => { const row = SIDE - 1 - textureRow; return Array.from(bytes.subarray((row * SIDE + x) * channels, (row * SIDE + x) * channels + channels)); };
  const centreOf = (rect: typeof SOURCE, x: number, y: number): Placement => ({ cx: (x + rect.w / 2) / SIDE, cy: (y + rect.h / 2) / SIDE, scale: 1, angle: 0 });
  const spread = (a: readonly number[], b: readonly number[]): number => Math.max(...a.map((value, index) => Math.abs(value - b[index]!)));
  const readRed = (texture: Texture, w: number, h: number): Uint8Array => {
    const target = new WebGLRenderTarget(w, h, { depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter, format: RGBAFormat, type: UnsignedByteType });
    target.texture.colorSpace = NoColorSpace;
    const material = new ShaderMaterial({
      vertexShader: 'void main() { gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D uSource; uniform vec2 uSize; void main() { gl_FragColor = vec4(texture2D(uSource, gl_FragCoord.xy / uSize).rrr, 1.0); }',
      uniforms: { uSource: { value: texture }, uSize: { value: [w, h] } }, depthTest: false, depthWrite: false, blending: NoBlending,
    });
    const quadGeometry = new PlaneGeometry(1, 1);
    const quad = new Mesh(quadGeometry, material);
    quad.frustumCulled = false;
    const scene = new Scene();
    scene.add(quad);
    renderer.setRenderTarget(target);
    renderer.render(scene, new OrthographicCamera(-1, 1, 1, -1, 0, 1));
    const rgba = new Uint8Array(w * h * 4);
    renderer.readRenderTargetPixels(target, 0, 0, w, h, rgba);
    renderer.setRenderTarget(null);
    target.dispose(); material.dispose(); quadGeometry.dispose();
    const out = new Uint8Array(w * h);
    for (let index = 0; index < out.length; index += 1) out[index] = rgba[index * 4]!;
    return out; // texture rows, bottom row first
  };
  const result: Record<string, unknown> = {};

  // R8, R14, R15: the copy lands where it was put and matches its source map by map; AO and everything outside stay as they were
  {
    const painter = make(fullMaps());
    const before = { albedo: painter.readBytes('albedo'), orm: painter.readBytes('orm'), height: painter.readBytes('height'), normal: painter.readBytes('normal') };
    place(painter, SOURCE, centreOf(SOURCE, 160, 160));
    const after = { albedo: painter.readBytes('albedo'), orm: painter.readBytes('orm'), height: painter.readBytes('height'), normal: painter.readBytes('normal') };
    const worst = { albedo: 0, rough: 0, height: 0, normal: 0, outside: 0, ao: 0 };
    for (let row = 0; row < SIDE; row += 1) for (let x = 0; x < SIDE; x += 1) {
      const inside = x >= 160 && x < 224 && row >= 160 && row < 224;
      const sx = x - 128, sr = row - 128;
      worst.ao = Math.max(worst.ao, Math.abs(at(after.orm, 4, x, row)[0]! - at(before.orm, 4, x, row)[0]!));
      if (!inside) {
        for (const key of ['albedo', 'orm', 'normal'] as const) worst.outside = Math.max(worst.outside, spread(at(after[key], 4, x, row), at(before[key], 4, x, row)));
        worst.outside = Math.max(worst.outside, spread(at(after.height, 1, x, row), at(before.height, 1, x, row)));
        continue;
      }
      worst.albedo = Math.max(worst.albedo, spread(at(after.albedo, 4, x, row).slice(0, 3), at(before.albedo, 4, sx, sr).slice(0, 3)));
      worst.rough = Math.max(worst.rough, spread(at(after.orm, 4, x, row).slice(1, 3), at(before.orm, 4, sx, sr).slice(1, 3)));
      worst.height = Math.max(worst.height, spread(at(after.height, 1, x, row), at(before.height, 1, sx, sr)));
      worst.normal = Math.max(worst.normal, spread(at(after.normal, 4, x, row).slice(0, 3), normalised(at(before.normal, 4, sx, sr))));
    }
    result['copyMatches'] = worst;
    painter.dispose();
  }

  // R8: the layer is a snapshot; painting over the source afterwards does not change what the copy shows
  {
    const painter = make(fullMaps());
    const before = painter.readBytes('albedo');
    const layer = createCloneLayer(renderer, painter, SOURCE);
    painter.paint([stamp({ x: 0.25, y: 0.25, size: 0.4 })], COLOUR_ONLY);
    const kinds = placementKinds({ height: true, normal: true });
    painter.ensureTargets(kinds);
    baker.bake({ painter, layer, fade: white(64, 64), placement: centreOf(SOURCE, 160, 160), strength: 1, kinds });
    const after = painter.readBytes('albedo');
    result['snapshot'] = spread(at(after, 4, 170, 170).slice(0, 3), at(before, 4, 42, 42).slice(0, 3));
    layer.dispose();
    painter.dispose();
  }

  // R14, R15: a picture without height and normal maps copies colour and roughness+metal only and makes no map by copying
  {
    const painter = make({ albedo: opaque(1), orm: opaque(2) });
    const { layer, kinds } = place(painter, SOURCE, centreOf(SOURCE, 160, 160));
    result['presence'] = [kinds, layer.normal === null, layer.hasHeight, painter.hasMap('height'), painter.hasMap('normal'), painter.journalTarget('override') === null];
    painter.dispose();
  }

  // R10: Strength 0 changes nothing; the fade scales the strength
  {
    const painter = make(fullMaps());
    const before = [painter.readBytes('albedo'), painter.readBytes('orm'), painter.readBytes('height'), painter.readBytes('normal')];
    place(painter, SOURCE, centreOf(SOURCE, 160, 160), 0);
    const after = [painter.readBytes('albedo'), painter.readBytes('orm'), painter.readBytes('height'), painter.readBytes('normal')];
    result['strengthZero'] = after.map((bytes, index) => bytes.some((value, position) => value !== before[index]![position]));
    painter.dispose();
  }

  // R11: a copy over the right edge continues on the left; a corner copy lands in all four corners
  {
    const painter = make(fullMaps());
    const before = painter.readBytes('albedo');
    place(painter, SOURCE, { cx: 253 / SIDE, cy: 128 / SIDE, scale: 1, angle: 0 });
    const after = painter.readBytes('albedo');
    // destination column x (wrapped) shows source column 32 + (x + 256 - 221); rows follow centre 128 - 32 = 96 -> source 32
    const wrapped = [0, 5, 28].map((x) => spread(at(after, 4, x, 100).slice(0, 3), at(before, 4, 32 + (x + SIDE - 221), 36).slice(0, 3)));
    const unwrapped = spread(at(after, 4, 230, 100).slice(0, 3), at(before, 4, 32 + (230 - 221), 36).slice(0, 3));
    result['wrap'] = [wrapped, unwrapped];
    painter.dispose();
  }

  // R15: the copied normal is turned with the copy, for both Y signs (a quarter turn maps (0.4, 0) to (0, 0.4) in OpenGL space)
  {
    const turnedAt = (direction: 'opengl' | 'directx') => {
      const painter = make({ albedo: opaque(1), orm: opaque(2), normal: constantNormal(179, 128, 234) }, direction);
      place(painter, SOURCE, { ...centreOf(SOURCE, 100, 100), angle: Math.PI / 2 });
      const centre = at(painter.readBytes('normal'), 4, 132, 132);
      painter.dispose();
      return centre;
    };
    result['turnOpengl'] = turnedAt('opengl');
    result['turnDirectx'] = turnedAt('directx');
  }

  // R4, R10: the highlight is a set of texels; the fade of hardness 1 is the mask, a soft edge ramps over its radius and never exceeds the mask's reach
  {
    const mask = createHighlightMask(renderer, SIDE);
    const fade = createEdgeFade(renderer);
    result['maskBeforePaint'] = mask.texture() === null;
    mask.paint([{ x: 0.5, y: 0.5, size: 0.25 }], 'square');
    mask.paint([{ x: 0.5, y: 0.5, size: 0.25 }], 'square'); // painting where it already is changes nothing
    const rect = { x: 64, y: 64, w: 128, h: 128 };
    const crisp = readRed(fade.compute(mask.texture()!, SIDE, rect, 0), rect.w, rect.h);
    const crispAt = (x: number, y: number): number => crisp[(y - rect.y) * rect.w + (x - rect.x)]!;
    result['crisp'] = [crispAt(128, 128), crispAt(96, 128), crispAt(95, 128), crispAt(159, 128), crispAt(160, 128), crispAt(70, 70)];
    const soft = readRed(fade.compute(mask.texture()!, SIDE, rect, 8), rect.w, rect.h);
    const softAt = (x: number, y: number): number => soft[(y - rect.y) * rect.w + (x - rect.x)]!;
    result['soft'] = [softAt(128, 128), softAt(96, 128), softAt(88, 128), softAt(87, 128), softAt(104, 128), softAt(103, 128)];
    mask.clear();
    result['cleared'] = Math.max(...readRed(mask.texture()!, SIDE, SIDE));
    const round = createHighlightMask(renderer, SIDE);
    round.paint([{ x: 0.5, y: 0.5, size: 0.5 }], 'round');
    const disc = readRed(round.texture()!, SIDE, SIDE);
    result['round'] = [disc[128 * SIDE + 128], disc[128 * SIDE + 250], disc[(128 + 70) * SIDE + 128 + 70], disc[128 * SIDE + 128 + 60]];
    round.paint([{ x: 0.99, y: 0.5, size: 0.1 }], 'round'); // wraps to the left edge
    result['maskWrap'] = readRed(round.texture()!, SIDE, SIDE)[128 * SIDE + 3];
    round.dispose();
    fade.dispose();
    mask.dispose();
  }

  baker.dispose();
  result['glError'] = gl.getError();
  renderer.dispose();
  return result;
}
