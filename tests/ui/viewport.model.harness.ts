import { Color, DataTexture, LinearSRGBColorSpace, Mesh, MeshStandardMaterial, PlaneGeometry, RGBAFormat, SRGBColorSpace, UnsignedByteType, Vector3, type ColorSpace, type Texture } from 'three';
import { createViewport, DEFAULT_VIEWPORT_SETTINGS, type ShadingMode } from '../../src/viewport';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { exportModelWithPictures } from '../../src/viewport/exportModelWithPictures';
import type { OverrideChannel } from '../../src/viewport/materialPictures';
import { createMapAdjustUniforms, setMapAdjust } from '../../src/viewport/mapAdjustUniforms';
import { createShadingModes } from '../../src/viewport/shadingModes';
import type { MapAdjust } from '../../src/viewport/viewportSettings';
import { buildTexturedQuadGlb, buildTriangleGlb } from '../viewport/glbBuilder';

const container = document.getElementById('container')!;
const viewport = createViewport(container, { settings: { ...DEFAULT_VIEWPORT_SETTINGS, grid: false } }); // the pixel checks are about the model; the ground grid has its own spec

function readPixels(): Uint8Array {
  const gl = viewport.renderer.getContext();
  viewport.renderer.render(viewport.scene, viewport.camera);
  const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
  gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  return pixels;
}

function readCenterPixel(): number[] {
  const gl = viewport.renderer.getContext();
  viewport.renderer.render(viewport.scene, viewport.camera);
  const pixel = new Uint8Array(4);
  gl.readPixels(Math.floor(gl.drawingBufferWidth / 2), Math.floor(gl.drawingBufferHeight / 2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  return Array.from(pixel);
}

// A coarse fingerprint of the picture: the pixel sums of a sparse grid, so two looks can be told apart and the same look recognised.
function fingerprint(): string {
  const pixels = readPixels();
  let sum = 0;
  for (let i = 0; i < pixels.length; i += 4 * 97) sum = (sum + pixels[i]! * 3 + pixels[i + 1]! * 5 + pixels[i + 2]! * 7) % 1_000_003;
  return String(sum);
}

function litFraction(): number {
  const pixels = readPixels();
  let lit = 0;
  for (let i = 0; i < pixels.length; i += 4) if (pixels[i]! + pixels[i + 1]! + pixels[i + 2]! > 12) lit += 1;
  return lit / (pixels.length / 4);
}

async function loadFixture(fileName: string) {
  const bytes = await (await fetch(`/tests/fixtures/models/${fileName}`)).arrayBuffer();
  const result = await viewport.loadModelAsset(bytes);
  if (!result.ok) return { ok: false as const, code: result.error.code, message: result.error.message };
  return { ok: true as const, radius: result.value.bounds.radius, textureCount: result.value.textures.length };
}

async function solidPng(colour: string): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(4, 4);
  const context = canvas.getContext('2d')!;
  context.fillStyle = colour;
  context.fillRect(0, 0, 4, 4);
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
}

// A GLB made in the page with two 4x4 solid PNGs (colour; and data for normal, rough, metal), so the texture path of the loader runs on real decoded images.
async function loadTexturedQuad() {
  const result = await viewport.loadModelAsset(buildTexturedQuadGlb(await solidPng('rgb(200, 90, 40)'), await solidPng('rgb(10, 90, 40)')));
  if (!result.ok) return { ok: false as const, code: result.error.code, message: result.error.message };
  const textures = result.value.textures;
  const blob = await textures[0]!.bytes();
  return { ok: true as const, channels: textures.map((info) => info.channel), sizes: textures.map((info) => [info.width, info.height]), pngSize: blob.size, pngType: blob.type };
}

function colourTexture(rgba: number[], space: ColorSpace = LinearSRGBColorSpace): Texture {
  const texture = new DataTexture(new Uint8Array(rgba), 1, 1, RGBAFormat, UnsignedByteType);
  texture.colorSpace = space;
  texture.needsUpdate = true;
  return texture;
}

// A quad with known maps and factors, put through the production shading modes, to read back what each flat look draws.
function drawKnownMaterial(options: { mode: ShadingMode; adjust?: Partial<MapAdjust>; maps: { albedo?: number[]; normal?: number[]; metalRough?: number[] }; roughness?: number; metalness?: number }): number[] {
  const adjust = createMapAdjustUniforms();
  if (options.adjust) setMapAdjust(adjust, options.adjust);
  const material = new MeshStandardMaterial({
    color: new Color(1, 1, 1),
    roughness: options.roughness ?? 1,
    metalness: options.metalness ?? 1,
    ...(options.maps.albedo ? { map: colourTexture(options.maps.albedo, SRGBColorSpace) } : {}),
    ...(options.maps.normal ? { normalMap: colourTexture(options.maps.normal) } : {}),
    ...(options.maps.metalRough ? { roughnessMap: colourTexture(options.maps.metalRough), metalnessMap: colourTexture(options.maps.metalRough) } : {}),
  });
  const quad = new Mesh(new PlaneGeometry(1, 1), material);
  viewport.scene.add(quad);
  const modes = createShadingModes(adjust);
  modes.apply(quad, options.mode);
  const pixel = readCenterPixel();
  modes.dispose(quad);
  viewport.scene.remove(quad);
  quad.geometry.dispose();
  material.dispose();
  return pixel;
}

// A 4x4 picture: one solid colour, or red over blue (top half red, bottom half blue) to tell an upright picture from a flipped one.
async function pictureBitmap(kind: string): Promise<ImageBitmap> {
  const canvas = new OffscreenCanvas(4, 4);
  const context = canvas.getContext('2d')!;
  if (kind === 'split') {
    context.fillStyle = 'rgb(255, 0, 0)';
    context.fillRect(0, 0, 4, 2);
    context.fillStyle = 'rgb(0, 0, 255)';
    context.fillRect(0, 2, 4, 2);
  } else {
    context.fillStyle = kind;
    context.fillRect(0, 0, 4, 4);
  }
  return createImageBitmap(canvas, { imageOrientation: 'none', colorSpaceConversion: 'none' });
}

async function setPicture(channel: OverrideChannel, kind: string | null, id = `${channel}-${kind}`, materialIndex = 0): Promise<void> {
  viewport.setMaterialPicture(materialIndex, channel, kind === null ? null : { id, bitmap: await pictureBitmap(kind) });
}

// The pixel where a world point lands on screen, so a check does not depend on how the camera is turned.
function pixelAtWorld(x: number, y: number, z: number): number[] {
  const gl = viewport.renderer.getContext();
  viewport.renderer.render(viewport.scene, viewport.camera);
  const screen = new Vector3(x, y, z).project(viewport.camera);
  const pixel = new Uint8Array(4);
  gl.readPixels(Math.floor((screen.x * 0.5 + 0.5) * gl.drawingBufferWidth), Math.floor((screen.y * 0.5 + 0.5) * gl.drawingBufferHeight), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  return Array.from(pixel);
}

function pixelOfImage(image: ImageBitmap | null | undefined): number[] | null {
  if (!image) return null;
  const canvas = new OffscreenCanvas(image.width, image.height);
  const context = canvas.getContext('2d')!;
  context.drawImage(image, 0, 0);
  return Array.from(context.getImageData(1, 1, 1, 1).data);
}

// Lays pictures over the textured quad, downloads it as a GLB, loads that GLB again and reports what the saved material holds.
async function exportWithPictures(overrides: { channel: OverrideChannel; colour: string }[]) {
  const glb = buildTexturedQuadGlb(await solidPng('rgb(200, 90, 40)'), await solidPng('rgb(10, 90, 40)'));
  const pictures = await Promise.all(overrides.map(async (entry) => {
    const canvas = new OffscreenCanvas(4, 4);
    const context = canvas.getContext('2d')!;
    context.fillStyle = entry.colour;
    context.fillRect(0, 0, 4, 4);
    return { materialIndex: 0, channel: entry.channel, blob: await canvas.convertToBlob({ type: 'image/png' }) };
  }));
  const exported = await exportModelWithPictures(glb, pictures);
  if (!exported.ok) return { ok: false as const, code: exported.error.code, message: exported.error.message };
  const loaded = await new GLTFLoader().parseAsync(await exported.value.arrayBuffer(), '');
  let material!: MeshStandardMaterial;
  loaded.scene.traverse((object) => {
    if ((object as Mesh).isMesh) material = (object as Mesh).material as MeshStandardMaterial;
  });
  return {
    ok: true as const,
    albedo: pixelOfImage(material.map?.image as ImageBitmap | undefined),
    normal: pixelOfImage(material.normalMap?.image as ImageBitmap | undefined),
    metalRough: pixelOfImage(material.roughnessMap?.image as ImageBitmap | undefined),
    sameMetalRoughImage: material.roughnessMap !== null && material.roughnessMap?.image === material.metalnessMap?.image,
    colour: material.color.toArray().slice(0, 3),
    roughness: material.roughness,
    metalness: material.metalness,
  };
}

Object.assign(window, {
  modelHarness: {
    exportWithPictures,
    setPicture,
    pixelAtWorld,
    centerPixel: readCenterPixel,
    shareOfColour: (r: number, g: number, b: number): number => {
      const pixels = readPixels();
      let matching = 0;
      for (let i = 0; i < pixels.length; i += 4) if (Math.abs(pixels[i]! - r) <= 3 && Math.abs(pixels[i + 1]! - g) <= 3 && Math.abs(pixels[i + 2]! - b) <= 3) matching += 1;
      return matching / (pixels.length / 4);
    },
    loadFixture,
    loadTexturedQuad,
    loadCompressed: async () => (await viewport.loadModelAsset(buildTriangleGlb({ extensionsRequired: ['KHR_draco_mesh_compression'] }))),
    loadNotGlb: async () => (await viewport.loadModelAsset(new TextEncoder().encode('hello').buffer)),
    unload: (): void => viewport.unloadModel(),
    setShadingMode: (mode: ShadingMode): void => viewport.setShadingMode(mode),
    setWireframe: (wireframe: boolean): void => viewport.setSettings({ wireframe }),
    setAdjust: (patch: Partial<MapAdjust>): void => viewport.setSettings({ mapAdjust: { ...DEFAULT_VIEWPORT_SETTINGS.mapAdjust, ...patch } }),
    setShading: (patch: { flatShading?: boolean; smoothAngleDeg?: number }): void => viewport.setSettings(patch),
    wireframeChildren: (): number => {
      let count = 0;
      viewport.scene.traverse((object) => {
        if (object.userData['isWireframeOverlay'] === true) count += 1;
      });
      return count;
    },
    fingerprint,
    litFraction,
    drawKnownMaterial,
    distance: (): number => viewport.cameraRig.distance(),
    homeDistance: (): number => viewport.cameraRig.homeDistance(),
    distanceLimits: () => viewport.cameraRig.distanceLimits(),
    radius: (): number => viewport.cameraRig.radius,
  },
});
