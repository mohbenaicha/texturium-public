import { Color, Mesh, NoColorSpace, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector4, WebGLRenderer, WebGLRenderTarget, type Texture } from 'three';
import type { StampPainter, PaintSettings } from '../../src/materialgen/compositing/gpu/createStampPainter';
import type { Stamp } from '../../src/materialgen/compositing/plan/planStamps';

// Compositing T3 (specs/materialgen/compositing/architecture.md A4): the stamp painter on real WebGL2. Pictures are 256 x 256; every position below is in picture order (row 0 is the top).

export type Bytes = Uint8Array<ArrayBuffer>;
export const SIDE = 256;
const TILE = 64;
export const GRID = { columns: 3, rows: 2, inset: 0.02 };
export const MATERIAL = { albedo: [200, 100, 50] as const, roughness: 51, metalness: 255 };
export const COLOUR_ONLY: PaintSettings = { material: MATERIAL, height: null, edgeBurn: null };

// Synthetic atlas: 0 solid, 1 left half, 2 disc, 3 black, 4 top half, 5 solid.
export function buildAtlas(): { data: Bytes; width: number; height: number } {
  const width = GRID.columns * TILE;
  const height = GRID.rows * TILE;
  const data = new Uint8Array(width * height);
  const valueOf = (tile: number, x: number, y: number): number => {
    if (tile === 1) return x < TILE / 2 ? 255 : 0;
    if (tile === 2) return Math.hypot(x - TILE / 2 + 0.5, y - TILE / 2 + 0.5) < 28 ? 255 : 0;
    if (tile === 3) return 0;
    if (tile === 4) return y < TILE / 2 ? 255 : 0;
    return 255;
  };
  for (let tile = 0; tile < GRID.columns * GRID.rows; tile += 1) {
    const ox = (tile % GRID.columns) * TILE;
    const oy = Math.floor(tile / GRID.columns) * TILE;
    for (let y = 0; y < TILE; y += 1) for (let x = 0; x < TILE; x += 1) data[(oy + y) * width + ox + x] = valueOf(tile, x, y);
  }
  return { data, width, height };
}

export const stamp = (over: Partial<Stamp> = {}): Stamp => ({ shape: 0, invert: false, x: 0.5, y: 0.5, size: 0.5, angle: 0, strength: 1, hardness: 1, ...over });
const at = (bytes: Uint8Array, x: number, row: number, channels = 4): number[] => Array.from(bytes.subarray((row * SIDE + x) * channels, (row * SIDE + x) * channels + channels));
const flat = (pattern: readonly number[]): Bytes => { const out = new Uint8Array(SIDE * SIDE * pattern.length); for (let index = 0; index < SIDE * SIDE; index += 1) out.set(pattern, index * pattern.length); return out; };
export const noise = (length: number, seed: number): Bytes => { let state = seed; const out = new Uint8Array(length); for (let index = 0; index < length; index += 1) { state = (state * 1664525 + 1013904223) >>> 0; out[index] = state >>> 24; } return out; };
export const differences = (a: Uint8Array, b: Uint8Array, channels: number, outside?: { x0: number; y0: number; x1: number; y1: number }): { count: number; max: number } => {
  let count = 0; let max = 0;
  for (let row = 0; row < SIDE; row += 1) for (let x = 0; x < SIDE; x += 1) {
    if (outside && x >= outside.x0 && x < outside.x1 && SIDE - 1 - row >= outside.y0 && SIDE - 1 - row < outside.y1) continue; // rectangle rows are texture rows (bottom up)
    for (let channel = 0; channel < channels; channel += 1) { const delta = Math.abs(a[(row * SIDE + x) * channels + channel]! - b[(row * SIDE + x) * channels + channel]!); if (delta > 0) count += 1; if (delta > max) max = delta; }
  }
  return { count, max };
};

export async function paintStampsFixture() {
  const { createStampPainter } = await import('../../src/materialgen/compositing/gpu/createStampPainter');
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas'), antialias: false, alpha: false });
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const atlas = buildAtlas();
  const make = (maps: Parameters<typeof createStampPainter>[1]['maps'] = {}, normalDirection: 'opengl' | 'directx' = 'opengl'): StampPainter =>
    createStampPainter(renderer, { side: SIDE, atlas, grid: GRID, maps, normalDirection });
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const lod = (texture: Texture, level: number): number[] => {
    const out = new WebGLRenderTarget(4, 4, { depthBuffer: false });
    out.texture.colorSpace = NoColorSpace;
    const material = new ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }',
      fragmentShader: `uniform sampler2D uTex; uniform float uLevel; varying vec2 vUv; void main() { gl_FragColor = vec4(textureLod(uTex, vec2(0.5), uLevel).rgb, 1.0); }`,
      uniforms: { uTex: { value: texture }, uLevel: { value: level } }, depthTest: false,
    });
    const holder = new Scene();
    const quad = new Mesh(new PlaneGeometry(1, 1), material);
    quad.frustumCulled = false;
    holder.add(quad);
    renderer.setRenderTarget(out);
    renderer.render(holder, camera);
    renderer.setRenderTarget(null);
    const pixel = new Uint8Array(4);
    renderer.readRenderTargetPixels(out, 0, 0, 1, 1, pixel);
    out.dispose(); material.dispose(); quad.geometry.dispose();
    return Array.from(pixel);
  };
  const result: Record<string, unknown> = {};
  const painted = (painter: StampPainter): Uint8Array => painter.readBytes('albedo');

  // R17 hardness: a hard stamp is flat to its box edge, a soft one fades to nothing there
  {
    const hard = make(); hard.paint([stamp({ hardness: 1 })], COLOUR_ONLY);
    const soft = make(); soft.paint([stamp({ hardness: 0 })], COLOUR_ONLY);
    result['hardCentre'] = at(painted(hard), 128, 128);
    result['hardNearEdge'] = at(painted(hard), 185, 128);
    result['softCentre'] = at(painted(soft), 128, 128);
    result['softNearEdge'] = at(painted(soft), 185, 128);
    result['outsideStamp'] = at(painted(hard), 10, 10);
    hard.dispose(); soft.dispose();
  }

  // R17 albedo blends in linear light and keeps alpha 255; roughness and metal blend as bytes; AO's channel is never written
  {
    const painter = make({ orm: flat([77, 128, 0, 255]) });
    painter.paint([stamp({ strength: 0.5 })], { ...COLOUR_ONLY, material: { albedo: [255, 255, 255], roughness: 51, metalness: 255 } });
    result['albedoHalfWhite'] = at(painted(painter), 128, 128);
    result['ormHalf'] = at(painter.readBytes('orm'), 128, 128);
    painter.paint([stamp({ strength: 1 })], COLOUR_ONLY);
    result['ormFull'] = at(painter.readBytes('orm'), 128, 128);
    result['ormFar'] = at(painter.readBytes('orm'), 10, 10);
    painter.dispose();
  }

  // R18 height: replace, strength, additive up and down, clamp; untouched without the switch
  {
    const heightAt = (settings: PaintSettings['height'], strength = 1, repeat = 1): number => {
      const painter = make();
      for (let index = 0; index < repeat; index += 1) painter.paint([stamp({ strength })], { ...COLOUR_ONLY, height: settings });
      const value = painter.readBytes('height')[128 * SIDE + 128]!;
      painter.dispose();
      return value;
    };
    result['heightReplace'] = heightAt({ mode: 'replace', value: 0.8 });
    result['heightReplaceHalf'] = heightAt({ mode: 'replace', value: 0.8 }, 0.5);
    result['heightAddUp'] = heightAt({ mode: 'add', value: 0.2 });
    result['heightAddDown'] = heightAt({ mode: 'add', value: -0.2 });
    result['heightAddClamp'] = heightAt({ mode: 'add', value: 0.9 }, 1, 2);
    const untouched = make({ height: noise(SIDE * SIDE, 5) });
    untouched.paint([stamp()], COLOUR_ONLY);
    result['heightUntouchedDiffs'] = differences(untouched.readBytes('height'), noise(SIDE * SIDE, 5), 1).count;
    untouched.dispose();
  }

  // R19 Edge burn: direction of the bump, dent, DirectX, base kept, order independence
  {
    const base = flat([160, 128, 240, 255]);
    const burn = (direction: 'raise' | 'dent', normalDirection: 'opengl' | 'directx' = 'opengl'): Uint8Array => {
      const painter = make({ normal: base }, normalDirection);
      painter.paint([stamp({ hardness: 0.7 })], { ...COLOUR_ONLY, edgeBurn: { direction, width: 2 } });
      const bytes = painter.readBytes('normal');
      painter.dispose();
      return bytes;
    };
    const raise = burn('raise');
    // R76 the bevel is a few texels wide, so each edge is read at its strongest pixel within the stamp's edge zone
    const strongest = (bytes: Uint8Array, channel: number, from: number, to: number, pick: 'min' | 'max', along: 'x' | 'row'): number[] => {
      let best: number[] | null = null;
      for (let step = from; step <= to; step += 1) {
        const pixel = along === 'x' ? at(bytes, step, 128) : at(bytes, 128, step);
        if (best === null || (pick === 'min' ? pixel[channel]! < best[channel]! : pixel[channel]! > best[channel]!)) best = pixel;
      }
      return best!;
    };
    result['burnLeft'] = strongest(raise, 0, 60, 90, 'min', 'x');
    result['burnRight'] = strongest(raise, 0, 166, 196, 'max', 'x');
    result['burnTop'] = strongest(raise, 1, 60, 90, 'max', 'row');
    result['burnBottom'] = strongest(raise, 1, 166, 196, 'min', 'row');
    result['burnCentre'] = at(raise, 128, 128);
    result['burnFar'] = at(raise, 10, 10);
    const dent = burn('dent');
    result['dentLeft'] = strongest(dent, 0, 60, 90, 'max', 'x');
    result['dentTop'] = strongest(dent, 1, 60, 90, 'min', 'row');
    const directx = burn('raise', 'directx');
    result['directxLeft'] = strongest(directx, 0, 60, 90, 'min', 'x');
    result['directxTop'] = strongest(directx, 1, 60, 90, 'min', 'row');
    const a = stamp({ x: 0.45, size: 0.4, shape: 2, angle: 0.3, hardness: 0.5 });
    const b = stamp({ x: 0.55, size: 0.4, shape: 0, angle: -0.5, hardness: 0.6 });
    const settings: PaintSettings = { ...COLOUR_ONLY, edgeBurn: { direction: 'raise', width: 2 } };
    const ab = make({ normal: base }); ab.paint([a, b], settings);
    const ba = make({ normal: base }); ba.paint([b, a], settings);
    const split = make({ normal: base }); split.paint([a], settings); split.paint([b], settings);
    result['burnOrderMax'] = Math.max(differences(ab.readBytes('normal'), ba.readBytes('normal'), 4).max, differences(ab.readBytes('normal'), split.readBytes('normal'), 4).max);
    result['burnMoved'] = differences(ab.readBytes('normal'), base, 4).count;
    ab.dispose(); ba.dispose(); split.dispose();
    const none = make({ normal: base }); none.paint([stamp()], COLOUR_ONLY);
    result['normalWithoutBurnDiffs'] = differences(none.readBytes('normal'), base, 4).count;
    none.dispose();

    // R75 the summed tilt is limited: tilt = n.xy / n.z minus the base's (the blend adds the tilt to that ratio exactly)
    const baseRatio = [(160 / 255 * 2 - 1) / (240 / 255 * 2 - 1), (128 / 255 * 2 - 1) / (240 / 255 * 2 - 1)] as const;
    const largestTilt = (bytes: Uint8Array): number => {
      let largest = 0;
      for (let index = 0; index < SIDE * SIDE; index += 1) {
        const z = (bytes[index * 4 + 2]! / 255) * 2 - 1;
        const x = (bytes[index * 4]! / 255) * 2 - 1;
        const y = (bytes[index * 4 + 1]! / 255) * 2 - 1;
        largest = Math.max(largest, Math.hypot(x / z - baseRatio[0], y / z - baseRatio[1]));
      }
      return largest;
    };
    const stacked = make({ normal: base });
    stacked.paint(Array.from({ length: 24 }, () => stamp({ size: 0.3, hardness: 1 })), { ...COLOUR_ONLY, edgeBurn: { direction: 'raise', width: 2 } });
    result['burnStackedTilt'] = largestTilt(stacked.readBytes('normal'));
    stacked.dispose();
    const single = make({ normal: base });
    single.paint([stamp({ size: 0.3, hardness: 0.7 })], { ...COLOUR_ONLY, edgeBurn: { direction: 'raise', width: 2 } });
    result['burnSingleTilt'] = largestTilt(single.readBytes('normal'));
    single.dispose();

    // R76 the bevel does not scale with the stamp: peak tilt and the width of the band along the row through a disc's centre, at two sizes
    const tiltAlongRow = (bytes: Uint8Array): number[] => Array.from({ length: SIDE }, (_, x) => {
      const index = 128 * SIDE + x;
      const z = (bytes[index * 4 + 2]! / 255) * 2 - 1;
      return Math.abs(((bytes[index * 4]! / 255) * 2 - 1) / z - baseRatio[0]);
    });
    for (const [name, size] of [['Half', 0.5], ['Full', 1]] as const) {
      const disc = make({ normal: base });
      disc.paint([stamp({ shape: 0, size, hardness: 0.7 })], { ...COLOUR_ONLY, edgeBurn: { direction: 'raise', width: 2 } }); // a soft solid stamp: the fade ramp is wide and grows with the size
      const bytes = disc.readBytes('normal');
      disc.dispose();
      const row = tiltAlongRow(bytes).slice(0, SIDE / 2); // the left edge only
      const peak = Math.max(...row);
      result[`burnDisc${name}Peak`] = largestTilt(bytes);
      result[`burnDisc${name}Width`] = row.filter((tilt) => tilt > peak / 2).length;
    }

    // R77 the Burn width setting: the same soft disc with a width of 1 and of 8
    for (const width of [1, 8]) {
      const disc = make({ normal: base });
      disc.paint([stamp({ shape: 0, size: 0.5, hardness: 0.7 })], { ...COLOUR_ONLY, edgeBurn: { direction: 'raise', width } });
      const row = tiltAlongRow(disc.readBytes('normal')).slice(0, SIDE / 2);
      disc.dispose();
      const peak = Math.max(...row);
      result[`burnWidth${String(width)}`] = row.filter((tilt) => tilt > peak / 2).length;
    }
  }

  // R16 wrap: a stamp near the left edge also appears at the right edge
  {
    const painter = make(); painter.paint([stamp({ x: 0.02, size: 0.1 })], COLOUR_ONLY);
    const bytes = painted(painter);
    result['wrapLeft'] = at(bytes, 2, 128);
    result['wrapRight'] = at(bytes, 253, 128);
    result['wrapMiddle'] = at(bytes, 128, 128);
    const far = make(); far.paint([stamp({ x: 1.5, y: -0.5, size: 0.1 })], COLOUR_ONLY); // unwrapped path coordinates
    result['unwrappedCentre'] = at(painted(far), 128, 128);
    painter.dispose(); far.dispose();
  }

  // R11 shape, orientation, rotation, invert (hard stamps of size 0.5: 20 texels from the centre is inside)
  {
    const covered = (over: Partial<Stamp>): Record<string, boolean> => {
      const painter = make(); painter.paint([stamp(over)], COLOUR_ONLY);
      const bytes = painted(painter);
      const isPainted = (x: number, row: number): boolean => at(bytes, x, row)[0] !== 128;
      painter.dispose();
      return { tl: isPainted(108, 108), tr: isPainted(148, 108), bl: isPainted(108, 148), br: isPainted(148, 148), corner: isPainted(76, 76) };
    };
    result['leftHalf'] = covered({ shape: 1 });
    result['leftHalfInverted'] = covered({ shape: 1, invert: true });
    result['leftHalfTurned180'] = covered({ shape: 1, angle: Math.PI });
    result['leftHalfTurned90'] = covered({ shape: 1, angle: Math.PI / 2 });
    result['topHalf'] = covered({ shape: 4 });
    result['disc'] = covered({ shape: 2 });
    result['black'] = covered({ shape: 3 });
  }

  // R20 defaults and exact starting bytes
  {
    const empty = make();
    result['defaultAlbedo'] = at(empty.readBytes('albedo'), 10, 10);
    result['defaultOrm'] = at(empty.readBytes('orm'), 10, 10);
    result['defaultHeight'] = at(empty.readBytes('height'), 10, 10, 1);
    result['defaultNormal'] = at(empty.readBytes('normal'), 10, 10);
    empty.dispose();
    const maps = { albedo: noise(SIDE * SIDE * 4, 1), orm: noise(SIDE * SIDE * 4, 2), height: noise(SIDE * SIDE, 3), normal: noise(SIDE * SIDE * 4, 4) };
    for (const kind of ['albedo', 'orm', 'normal'] as const) for (let index = 3; index < maps[kind].length; index += 4) maps[kind][index] = 255;
    const loaded = make(maps);
    result['startDiffs'] = ['albedo', 'orm', 'height', 'normal'].map((kind) => differences(loaded.readBytes(kind as 'albedo'), maps[kind as 'albedo'], kind === 'height' ? 1 : 4).count);
    const rect = loaded.paint([stamp({ size: 0.1 }), stamp({ x: 0.2, y: 0.8, size: 0.1, shape: 2 })], { material: MATERIAL, height: { mode: 'replace', value: 0.9 }, edgeBurn: { direction: 'raise', width: 2 } })!;
    result['rect'] = rect;
    result['outsideRectDiffs'] = ['albedo', 'orm', 'height', 'normal'].map((kind) => differences(loaded.readBytes(kind as 'albedo'), maps[kind as 'albedo'], kind === 'height' ? 1 : 4, rect).count);
    result['insideRectChanged'] = differences(loaded.readBytes('albedo'), maps.albedo, 4).count;
    loaded.dispose();
  }

  // B2 the mips are not regenerated per draw and are rebuilt on demand
  {
    const painter = make();
    painter.paint([stamp({ size: 1, hardness: 1 })], COLOUR_ONLY);
    result['mipBefore'] = lod(painter.texture('albedo'), 6)[0];
    painter.rebuildMipmaps();
    result['mipAfter'] = lod(painter.texture('albedo'), 6)[0];
    painter.dispose();
  }

  // A4.3 many stamps in one call: every chunk is drawn
  {
    const painter = make();
    const many = Array.from({ length: 700 }, (_, index) => stamp({ x: 0.02 + (index / 700) * 0.96, y: 0.5, size: 0.02, hardness: 1 }));
    const rect = painter.paint(many, COLOUR_ONLY);
    const bytes = painted(painter);
    result['manyFirst'] = at(bytes, 8, 128)[0];
    result['manyLast'] = at(bytes, 246, 128)[0];
    result['manyRect'] = rect;
    result['emptyPaint'] = painter.paint([], COLOUR_ONLY);
    painter.dispose();
  }

  // the renderer is left as found
  {
    const probe = new WebGLRenderTarget(8, 8);
    renderer.setRenderTarget(probe);
    renderer.autoClear = true;
    renderer.setClearColor(new Color(0x123456), 0.25);
    renderer.setViewport(1, 2, 3, 4);
    const painter = make();
    painter.paint([stamp()], { material: MATERIAL, height: { mode: 'replace', value: 0.5 }, edgeBurn: { direction: 'raise', width: 2 } });
    result['stateTarget'] = renderer.getRenderTarget() === probe;
    result['stateAutoClear'] = renderer.autoClear;
    result['stateClear'] = [renderer.getClearColor(new Color()).getHex(), renderer.getClearAlpha()];
    result['stateViewport'] = renderer.getViewport(new Vector4()).toArray();
    result['stateColourMask'] = Array.from(gl.getParameter(gl.COLOR_WRITEMASK) as boolean[]);
    result['stateScissor'] = gl.isEnabled(gl.SCISSOR_TEST);
    painter.dispose();
    renderer.setRenderTarget(null);
    probe.dispose();
  }

  // resources: repeated painting grows nothing, dispose frees what the painter made
  {
    const before = { textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries };
    const painter = make();
    const settings: PaintSettings = { material: MATERIAL, height: { mode: 'add', value: 0.1 }, edgeBurn: { direction: 'raise', width: 2 } };
    painter.paint([stamp()], settings);
    const first = { textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries };
    for (let index = 0; index < 20; index += 1) painter.paint([stamp({ x: 0.2 + index * 0.03 })], settings);
    const later = { textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries };
    painter.dispose();
    const after = { textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries };
    result['growth'] = [later.textures - first.textures, later.geometries - first.geometries];
    result['leftAfterDispose'] = [after.textures - before.textures, after.geometries - before.geometries];
  }

  result['glError'] = gl.getError();
  renderer.dispose();
  return result;
}
