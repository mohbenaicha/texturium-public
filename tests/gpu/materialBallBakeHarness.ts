import { AmbientLight, Color, DirectionalLight, Mesh, MeshStandardMaterial, PerspectiveCamera, PMREMGenerator, Scene, SphereGeometry, SRGBColorSpace, WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import baseMaterialsFile from '../../src/materialgen/data/base-materials.json';
import { GENERIC, parseBaseMaterials, type BaseMaterial } from '../../src/materialgen/masks/table/baseMaterials';

export interface MaterialBallSheet {
  ok: boolean;
  errorMessage?: string;
  webpBase64?: string;
  names?: string[]; // Generic first, then the table in file order: the cell of a name is its index
  bytes?: number;
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  return btoa(binary);
}

/**
 * Compositing R54: the one-off bake of the material ball sheet (run by tests/gpu/bakeMaterialBalls.manual.ts). One sphere lit by the same three lights and room
 * environment the picker used to draw at run time, one ball per material into a `columns` x `columns` sheet of `cell` px cells, written as lossy WebP with alpha.
 */
export async function bakeMaterialBalls(cell: number, columns: number, quality: number): Promise<MaterialBallSheet> {
  const materials: BaseMaterial[] = [GENERIC, ...parseBaseMaterials(baseMaterialsFile)];
  if (materials.length > columns * columns) return { ok: false, errorMessage: `${materials.length} materials do not fit ${columns} x ${columns} cells.` };

  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas'), antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(cell, cell, false);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = SRGBColorSpace;
  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, 0.04);
  room.dispose();
  const scene = new Scene();
  scene.environment = environment.texture;
  const material = new MeshStandardMaterial();
  const geometry = new SphereGeometry(0.92, 48, 24);
  scene.add(new Mesh(geometry, material), new AmbientLight(0xffffff, 0.35));
  const key = new DirectionalLight(0xffffff, 1.6);
  key.position.set(-2, 2.5, 3);
  const rim = new DirectionalLight(0xbcd0ff, 0.6);
  rim.position.set(3, -1, -2);
  scene.add(key, rim);
  const camera = new PerspectiveCamera(30, 1, 0.1, 20);
  camera.position.set(0, 0, 4.1);

  const sheet = document.createElement('canvas');
  sheet.width = cell * columns;
  sheet.height = cell * columns;
  const context = sheet.getContext('2d')!;
  materials.forEach((entry, index) => {
    material.color.set(new Color().setRGB(entry.rgb[0] / 255, entry.rgb[1] / 255, entry.rgb[2] / 255, SRGBColorSpace));
    material.roughness = entry.roughness;
    material.metalness = entry.metal;
    renderer.render(scene, camera);
    context.drawImage(renderer.domElement, (index % columns) * cell, Math.floor(index / columns) * cell, cell, cell);
  });

  geometry.dispose();
  material.dispose();
  environment.dispose();
  pmrem.dispose();
  renderer.dispose();

  const blob = await new Promise<Blob | null>((resolve) => sheet.toBlob(resolve, 'image/webp', quality));
  if (blob === null || blob.type !== 'image/webp') return { ok: false, errorMessage: 'This browser could not encode WebP.' };
  return { ok: true, webpBase64: await blobToBase64(blob), names: materials.map((entry) => entry.name), bytes: blob.size };
}
