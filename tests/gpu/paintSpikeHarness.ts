import {
  AddEquation, Color, CustomBlending, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, NoColorSpace, OneFactor,
  OneMinusSrcAlphaFactor, OrthographicCamera, PlaneGeometry, RedFormat, RepeatWrapping, ReverseSubtractEquation, RGBAFormat, RGFormat, Scene, ShaderMaterial, SRGBColorSpace,
  SrcAlphaFactor, UnsignedByteType, WebGLRenderer, WebGLRenderTarget, ZeroFactor,
} from 'three';

// Compositing T1 (specs/materialgen/compositing/architecture.md A2, A4, A6, A8): the facts the painter design rests on, checked on real WebGL2, and the first timings.
// A spike: nothing here is production code.

type Blend = 'mix' | 'add' | 'sub' | 'sum';
interface Stamp { x: number; y: number; size: number; angle: number; value: [number, number, number]; alpha: number }

const VERTEX = `
attribute vec4 iPlace;
attribute vec4 iValue;
varying vec2 vLocal;
varying vec4 vValue;
void main() {
  float c = cos(iPlace.w); float s = sin(iPlace.w);
  vec2 rotated = vec2(c * position.x - s * position.y, s * position.x + c * position.y) * iPlace.z;
  vLocal = position.xy + 0.5;
  vValue = iValue;
  gl_Position = vec4((iPlace.xy + rotated) * 2.0 - 1.0, 0.0, 1.0);
}`;
const FRAGMENT = `
varying vec2 vLocal;
varying vec4 vValue;
void main() {
  float m = 1.0 - smoothstep(0.40, 0.5, length(vLocal - 0.5));
  gl_FragColor = vec4(vValue.rgb, vValue.a * m);
}`;
const SAMPLE_VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }';
const sampleFragment = (body: string): string => `uniform sampler2D uTex; varying vec2 vUv; void main() { ${body} }`;

function stampMaterial(blend: Blend): ShaderMaterial {
  const material = new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, depthTest: false, depthWrite: false, blending: CustomBlending });
  material.blendEquation = blend === 'sub' ? ReverseSubtractEquation : AddEquation;
  material.blendEquationAlpha = AddEquation;
  material.blendSrc = blend === 'sum' ? OneFactor : SrcAlphaFactor;
  material.blendDst = blend === 'mix' ? OneMinusSrcAlphaFactor : OneFactor;
  material.blendSrcAlpha = ZeroFactor; // review B3: the destination alpha is kept
  material.blendDstAlpha = OneFactor;
  return material;
}

function makeTarget(size: number, kind: 'srgb' | 'srgbMips' | 'rgba' | 'r8' | 'rg16f'): WebGLRenderTarget {
  const target = new WebGLRenderTarget(size, size, {
    depthBuffer: false,
    generateMipmaps: kind === 'srgbMips',
    minFilter: kind === 'srgbMips' ? LinearMipmapLinearFilter : LinearFilter,
    magFilter: LinearFilter,
    wrapS: RepeatWrapping,
    wrapT: RepeatWrapping,
    format: kind === 'r8' ? RedFormat : kind === 'rg16f' ? RGFormat : RGBAFormat,
    type: kind === 'rg16f' ? HalfFloatType : UnsignedByteType,
  });
  target.texture.colorSpace = kind === 'srgb' || kind === 'srgbMips' ? SRGBColorSpace : NoColorSpace;
  return target;
}

function makeStampBatch(count: number): { geometry: InstancedBufferGeometry; place: Float32Array; value: Float32Array; mesh: Mesh } {
  const base = new PlaneGeometry(1, 1);
  const geometry = new InstancedBufferGeometry();
  geometry.index = base.index;
  geometry.setAttribute('position', base.getAttribute('position'));
  const place = new Float32Array(count * 4);
  const value = new Float32Array(count * 4);
  geometry.setAttribute('iPlace', new InstancedBufferAttribute(place, 4));
  geometry.setAttribute('iValue', new InstancedBufferAttribute(value, 4));
  geometry.instanceCount = count;
  const mesh = new Mesh(geometry);
  mesh.frustumCulled = false;
  return { geometry, place, value, mesh };
}

function fillBatch(batch: { place: Float32Array; value: Float32Array }, stamps: Stamp[]): void {
  stamps.forEach((stamp, index) => {
    batch.place.set([stamp.x, stamp.y, stamp.size, stamp.angle], index * 4);
    batch.value.set([...stamp.value, stamp.alpha], index * 4);
  });
}

function pseudoStamps(count: number, size: number): Stamp[] {
  let seed = 12345;
  const next = (): number => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  return Array.from({ length: count }, () => ({ x: next(), y: next(), size, angle: next() * 6.28, value: [next(), next(), next()] as [number, number, number], alpha: 0.2 + next() * 0.8 }));
}

export async function paintSpikeFixture() {
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas'), antialias: false, alpha: false });
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const materials: Record<Blend, ShaderMaterial> = { mix: stampMaterial('mix'), add: stampMaterial('add'), sub: stampMaterial('sub'), sum: stampMaterial('sum') };
  const sync = (target: WebGLRenderTarget): void => { renderer.readRenderTargetPixels(target, 0, 0, 1, 1, new Uint8Array(4)); };
  const props = (object: object): Record<string, unknown> => (renderer.properties as unknown as { get(o: object): Record<string, unknown> }).get(object);

  const clear = (target: WebGLRenderTarget, rgb: [number, number, number], alpha: number): void => {
    renderer.setRenderTarget(target);
    renderer.setClearColor(new Color().setRGB(rgb[0], rgb[1], rgb[2], NoColorSpace), alpha);
    renderer.clear();
    renderer.setRenderTarget(null);
  };
  const draw = (target: WebGLRenderTarget, blend: Blend, batch: { mesh: Mesh }): void => {
    batch.mesh.material = materials[blend];
    scene.add(batch.mesh);
    renderer.setRenderTarget(target);
    renderer.autoClear = false;
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    scene.remove(batch.mesh);
  };
  const stampOnce = (target: WebGLRenderTarget, blend: Blend, stamp: Stamp): void => {
    const batch = makeStampBatch(1);
    fillBatch(batch, [stamp]);
    draw(target, blend, batch);
    batch.geometry.dispose();
  };
  const sampleToRgba = (texture: WebGLRenderTarget['texture'], body: string, size = 8): Uint8Array => {
    const out = makeTarget(size, 'rgba');
    const material = new ShaderMaterial({ vertexShader: SAMPLE_VERTEX, fragmentShader: sampleFragment(body), uniforms: { uTex: { value: texture } }, depthTest: false });
    const quad = new Mesh(new PlaneGeometry(1, 1), material);
    quad.frustumCulled = false;
    const holder = new Scene();
    holder.add(quad);
    renderer.setRenderTarget(out);
    renderer.render(holder, camera);
    renderer.setRenderTarget(null);
    const pixels = new Uint8Array(size * size * 4);
    renderer.readRenderTargetPixels(out, 0, 0, size, size, pixels);
    out.dispose();
    material.dispose();
    quad.geometry.dispose();
    return pixels;
  };
  const centre = (target: WebGLRenderTarget, size: number): Uint8Array => {
    const pixel = new Uint8Array(4);
    renderer.readRenderTargetPixels(target, size >> 1, size >> 1, 1, 1, pixel);
    return pixel;
  };

  const middle: Stamp = { x: 0.5, y: 0.5, size: 0.5, angle: 0, value: [1, 1, 1], alpha: 0.5 };
  const result: Record<string, unknown> = {};

  // C1: albedo target SRGB8_ALPHA8, blending in linear light, destination alpha kept (B3)
  {
    const albedo = makeTarget(256, 'srgb');
    clear(albedo, [0, 0, 0], 1);
    stampOnce(albedo, 'mix', middle);
    const pixel = centre(albedo, 256);
    result['albedoMid'] = pixel[0]; // linear 0.5 encodes to about 188; encoded-space blending would give 128
    result['albedoAlpha'] = pixel[3];
    albedo.dispose();
  }

  // C2: R8 blending: replace, add and subtract (read through a sample pass)
  {
    const height = makeTarget(256, 'r8');
    clear(height, [0.2, 0, 0], 1);
    stampOnce(height, 'mix', { ...middle, value: [1, 0, 0], alpha: 0.5 });
    const replace = sampleToRgba(height.texture, 'gl_FragColor = vec4(texture2D(uTex, vec2(0.5)).rrr, 1.0);')[0]!;
    clear(height, [0.8, 0, 0], 1);
    stampOnce(height, 'sub', { ...middle, value: [1, 0, 0], alpha: 0.5 });
    const subtract = sampleToRgba(height.texture, 'gl_FragColor = vec4(texture2D(uTex, vec2(0.5)).rrr, 1.0);')[0]!;
    result['r8Replace'] = replace; // 0.2 + 0.5 x (1 - 0.2) = 0.6 = 153
    result['r8Subtract'] = subtract; // 0.8 - 0.5 = 0.3 = 77
    height.dispose();
  }

  // C3: raw colorMask keeps R and A (review B4) and is undone afterwards
  {
    const orm = makeTarget(256, 'rgba');
    clear(orm, [50 / 255, 100 / 255, 150 / 255], 1);
    gl.colorMask(false, true, true, false);
    stampOnce(orm, 'mix', { ...middle, value: [1, 1, 1], alpha: 1 });
    gl.colorMask(true, true, true, true);
    const masked = centre(orm, 256);
    stampOnce(orm, 'mix', { ...middle, size: 0.25, value: [0, 0, 0], alpha: 1 });
    const unmasked = centre(orm, 256);
    result['colorMaskKept'] = [masked[0], masked[3]]; // 50, 255
    result['colorMaskWritten'] = [masked[1], masked[2]]; // 255, 255
    result['afterRestore'] = [unmasked[0], unmasked[1], unmasked[2]]; // 0, 0, 0
    orm.dispose();
  }

  // C4: three's mipmap regeneration after each render, and the toggle (review B2)
  {
    let regenerated = 0;
    const original = gl.generateMipmap.bind(gl);
    gl.generateMipmap = (target: number) => { regenerated += 1; original(target); };
    const albedo = makeTarget(256, 'srgbMips');
    clear(albedo, [1, 0, 0], 1);
    const batch = makeStampBatch(1);
    fillBatch(batch, [{ ...middle, alpha: 0 }]);
    const before = regenerated;
    for (let index = 0; index < 5; index += 1) draw(albedo, 'mix', batch);
    result['mipCallsWithGenerateOn'] = regenerated - before; // 5 means three regenerates after every render
    albedo.texture.generateMipmaps = false;
    const mid = regenerated;
    for (let index = 0; index < 5; index += 1) draw(albedo, 'mix', batch);
    result['mipCallsAfterOff'] = regenerated - mid; // 0
    const texture = props(albedo.texture)['__webglTexture'] as WebGLTexture;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    renderer.resetState();
    const level3 = sampleToRgba(albedo.texture, 'gl_FragColor = vec4(textureLod(uTex, vec2(0.5), 3.0).rgb, 1.0);');
    result['mipLevel3Red'] = level3[0]; // 255 when the storage kept its levels after the toggle
    gl.generateMipmap = original;
    batch.geometry.dispose();
    albedo.dispose();
  }

  // C5: RG16F renderable, ONE,ONE accumulation order independent
  {
    result['halfFloatExtensions'] = [gl.getExtension('EXT_color_buffer_float') !== null, gl.getExtension('EXT_color_buffer_half_float') !== null];
    const slope = makeTarget(256, 'rg16f');
    clear(slope, [0, 0, 0], 0);
    stampOnce(slope, 'sum', { ...middle, size: 0.5, value: [0.25, 0.5, 0], alpha: 1 });
    stampOnce(slope, 'sum', { ...middle, size: 0.5, value: [0.25, 0.5, 0], alpha: 1 });
    const pixels = sampleToRgba(slope.texture, 'gl_FragColor = vec4(texture2D(uTex, vec2(0.5)).rg, 0.0, 1.0);');
    const at = (8 * 4 + 4) * 4;
    result['slopeSum'] = [pixels[at], pixels[at + 1]]; // 128, 255
    slope.dispose();
  }

  // C6: raw tile copies keep the bytes of an sRGB target exactly (review M4)
  {
    const live = makeTarget(256, 'srgb');
    clear(live, [0.1, 0.2, 0.3], 1);
    const batch = makeStampBatch(20);
    fillBatch(batch, pseudoStamps(20, 0.3));
    draw(live, 'mix', batch);
    const before = new Uint8Array(256 * 256 * 4);
    renderer.readRenderTargetPixels(live, 0, 0, 256, 256, before);
    const atlas = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, atlas);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.SRGB8_ALPHA8, 128, 128);
    const liveFramebuffer = props(live)['__webglFramebuffer'] as WebGLFramebuffer;
    const liveTexture = props(live.texture)['__webglTexture'] as WebGLTexture;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, liveFramebuffer);
    gl.bindTexture(gl.TEXTURE_2D, atlas);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 64, 64, 64, 64);
    const copyError = gl.getError();
    renderer.resetState();
    stampOnce(live, 'mix', { x: 0.375, y: 0.375, size: 0.4, angle: 0.3, value: [1, 0, 0], alpha: 1 }); // paints over the tile (64..128 of 256 = 0.25..0.5)
    const changed = new Uint8Array(256 * 256 * 4);
    renderer.readRenderTargetPixels(live, 0, 0, 256, 256, changed);
    const slotFramebuffer = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, slotFramebuffer);
    gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, atlas, 0);
    gl.bindTexture(gl.TEXTURE_2D, liveTexture);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 64, 64, 0, 0, 64, 64);
    const restoreError = gl.getError();
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    renderer.resetState();
    const after = new Uint8Array(256 * 256 * 4);
    renderer.readRenderTargetPixels(live, 0, 0, 256, 256, after);
    let tileDiffs = 0;
    let paintedChanged = 0;
    let outsideDiffs = 0;
    for (let y = 0; y < 256; y += 1) for (let x = 0; x < 256; x += 1) {
      const at = (y * 256 + x) * 4;
      const inTile = x >= 64 && x < 128 && y >= 64 && y < 128;
      for (let channel = 0; channel < 4; channel += 1) {
        if (inTile && after[at + channel] !== before[at + channel]) tileDiffs += 1;
        if (inTile && changed[at + channel] !== before[at + channel]) paintedChanged += 1;
        if (!inTile && after[at + channel] !== changed[at + channel]) outsideDiffs += 1;
      }
    }
    result['rawCopy'] = { copyError, restoreError, tileDiffs, paintedChanged, outsideDiffs }; // errors 0, tileDiffs 0, paintedChanged > 0, outsideDiffs 0
    gl.deleteTexture(atlas);
    gl.deleteFramebuffer(slotFramebuffer);
    batch.geometry.dispose();
    live.dispose();
  }

  // P: timings at S = 2048 (milliseconds per frame of work, synchronised by a 1 pixel read)
  {
    const S = 2048;
    const albedo = makeTarget(S, 'srgbMips');
    albedo.texture.generateMipmaps = false; // as the design says, after the first init
    const orm = makeTarget(S, 'rgba');
    const height = makeTarget(S, 'r8');
    clear(albedo, [0.2, 0.2, 0.2], 1);
    clear(orm, [1, 0.5, 0], 1);
    clear(height, [0.5, 0, 0], 1);
    const timeFrame = (stampsPerFrame: number, size: number, frames: number, mips: 'none' | 'manual'): number => {
      const batch = makeStampBatch(stampsPerFrame);
      fillBatch(batch, pseudoStamps(stampsPerFrame, size));
      const albedoTexture = props(albedo.texture)['__webglTexture'] as WebGLTexture;
      const run = (): void => {
        draw(albedo, 'mix', batch);
        gl.colorMask(false, true, true, false);
        draw(orm, 'mix', batch);
        gl.colorMask(true, true, true, true);
        draw(height, 'mix', batch);
        if (mips === 'manual') {
          gl.bindTexture(gl.TEXTURE_2D, albedoTexture);
          gl.generateMipmap(gl.TEXTURE_2D);
          renderer.resetState();
        }
      };
      for (let warm = 0; warm < frames; warm += 1) run(); // warm-up: the GPU clock and the driver
      sync(albedo);
      sync(height);
      const start = performance.now();
      for (let frame = 0; frame < frames; frame += 1) run();
      sync(albedo);
      sync(height);
      const elapsed = (performance.now() - start) / frames;
      batch.geometry.dispose();
      return Math.round(elapsed * 100) / 100;
    };
    result['msFrame64Small'] = timeFrame(64, 0.12, 20, 'none'); // P1b / P3: albedo + orm + height, 64 stamps of s = 0.12
    result['msFrame64SmallMips'] = timeFrame(64, 0.12, 20, 'manual'); // plus a manual mipmap rebuild of albedo (P6)
    result['msFrame8Large'] = timeFrame(8, 0.5, 10, 'none'); // eight stamps of s = 0.5
    result['msFrame64Tiny'] = timeFrame(64, 0.02, 20, 'none');

    // P4 / P5: 150 tiles on 3 targets, raw copy to a slot atlas, and the three-copy swap
    const slotAtlas = [gl.SRGB8_ALPHA8, gl.RGBA8, gl.R8].map((format) => {
      const texture = gl.createTexture()!; // the same format as the live target, or copyTexSubImage2D is INVALID_OPERATION
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, 2048, 1024);
      return texture;
    });
    gl.getError();
    const framebuffers = [albedo, orm, height].map((target) => props(target)['__webglFramebuffer'] as WebGLFramebuffer);
    const copyTiles = (tiles: number): void => {
      for (let target = 0; target < 3; target += 1) {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, framebuffers[target]!);
        gl.bindTexture(gl.TEXTURE_2D, slotAtlas[target]!);
        for (let tile = 0; tile < tiles; tile += 1) gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, (tile % 32) * 64, (tile >> 5) * 64, (tile * 37 % 32) * 64, (tile * 11 % 32) * 64, 64, 64);
      }
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      renderer.resetState();
    };
    for (let rep = 0; rep < 20; rep += 1) copyTiles(150); // warm-up: the GPU clock and the driver
    sync(albedo);
    sync(height);
    result['copyGlError'] = gl.getError(); // 0
    let start = performance.now();
    for (let rep = 0; rep < 40; rep += 1) copyTiles(150);
    sync(albedo);
    sync(orm);
    sync(height);
    result['msCopy150Tiles3Targets'] = Math.round(((performance.now() - start) / 40) * 100) / 100;
    start = performance.now();
    for (let rep = 0; rep < 40; rep += 1) { copyTiles(150); copyTiles(150); copyTiles(150); } // swap = 3 copies per tile (same cost class)
    sync(albedo);
    sync(orm);
    sync(height);
    result['msSwap150Tiles3Targets'] = Math.round(((performance.now() - start) / 40) * 100) / 100;

    // three's own regeneration when generateMipmaps stays on: cost of the same frame
    albedo.texture.generateMipmaps = true;
    result['msFrame64SmallAutoMips'] = timeFrame(64, 0.12, 10, 'none');
    albedo.texture.generateMipmaps = false;

    slotAtlas.forEach((texture) => gl.deleteTexture(texture));
    [albedo, orm, height].forEach((target) => target.dispose());
  }

  result['glError'] = gl.getError();
  Object.values(materials).forEach((material) => material.dispose());
  renderer.dispose();
  return result;
}
