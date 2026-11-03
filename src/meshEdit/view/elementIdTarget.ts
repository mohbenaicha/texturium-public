import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  FrontSide,
  Mesh,
  NearestFilter,
  NoBlending,
  NoColorSpace,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type Material,
  type Side,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { buildElementOffsets } from '../model/elementIds';
import { CLICK_REACH_PX, collectIdsInMask, encodeElementId, pickNearestId, type IdPixels } from '../model/idPixels';
import type { ShapeMask } from '../model/shapeMask';
import type { EditSession } from './editCommands';
import type { SessionMesh } from './sessionState';

export type IdPass = 'visible' | 'hidden';

export interface ElementIdTarget {
  pickAt(canvasX: number, canvasY: number, pass: IdPass, reachPx?: number): number; // (canvasX, canvasY) in CSS pixels from the canvas's top-left; global element id under the pixel (or within reachPx CSS pixels of it, default CLICK_REACH_PX), 0 = background
  pickInMask(mask: ShapeMask): Set<number>; // every visible element with a pixel under the mask; the mask counts CSS pixels of the canvas
  visibleTexture(): Texture; // the visible pass, current for the camera and geometry as they are now (the outline reads it)
  dispose(): void;
}

interface ElementIdTargetOptions {
  renderer: WebGLRenderer;
  canvas: HTMLCanvasElement;
  camera: () => Camera;
  session: Pick<EditSession, 'meshes' | 'geometryVersion'>;
}

interface IdMesh {
  source: SessionMesh;
  editable: SessionMesh['mesh'];
  offset: number;
  shown: BufferGeometry;
  visible: Mesh;
  hidden: Mesh;
  geometries: BufferGeometry[];
}

interface RenderedPass {
  target: WebGLRenderTarget;
  scene: Scene;
  key: number[] | null;
}

const VERTEX_SHADER = `
attribute vec4 elementColor;
varying vec4 vElementColor;
void main() {
  vElementColor = elementColor;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAGMENT_SHADER = `
varying vec4 vElementColor;
void main() {
  gl_FragColor = vElementColor;
}`;

// Every vertex belongs to one element, so a flat colour per vertex paints each element in its own colour.
function buildColorAttribute(editable: SessionMesh['mesh'], offset: number): BufferAttribute {
  const colors = new Uint8Array(editable.elementOfVertex.length * 4);
  for (let v = 0; v < editable.elementOfVertex.length; v += 1) {
    const local = editable.elementOfVertex[v]!;
    if (local < 0) continue;
    colors.set([...encodeElementId(offset + local), 255], v * 4);
  }
  return new BufferAttribute(colors, 4, true);
}

function makeIdMesh(geometry: BufferGeometry, material: Material): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.matrixAutoUpdate = false;
  mesh.matrixWorldAutoUpdate = false;
  mesh.frustumCulled = false;
  return mesh;
}

const SIDES: Side[] = [FrontSide, BackSide, DoubleSide];

/** R6, R7, R10: the model drawn off-screen with one flat colour per element, so a pixel names the element behind it. */
export function createElementIdTarget({ renderer, canvas, camera, session }: ElementIdTargetOptions): ElementIdTarget {
  const materials = new Map<Side, ShaderMaterial>(
    SIDES.map((side) => [side, new ShaderMaterial({ vertexShader: VERTEX_SHADER, fragmentShader: FRAGMENT_SHADER, blending: NoBlending, side, toneMapped: false })]),
  );
  const makePass = (): RenderedPass => {
    const target = new WebGLRenderTarget(1, 1, { minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: true, generateMipmaps: false });
    target.texture.colorSpace = NoColorSpace;
    return { target, scene: new Scene(), key: null };
  };
  const passes: Record<IdPass, RenderedPass> = { visible: makePass(), hidden: makePass() };
  let idMeshes: IdMesh[] = [];
  const size = new Vector2();

  const disposeMeshes = (): void => {
    for (const idMesh of idMeshes) {
      idMesh.visible.removeFromParent();
      idMesh.hidden.removeFromParent();
      idMesh.geometries.forEach((geometry) => geometry.dispose());
    }
    idMeshes = [];
  };

  // Rebuilt only for a mesh whose topology or index changed; moving vertices shares the session's position buffer.
  function syncMeshes(): void {
    const sources = session.meshes();
    const offsets = buildElementOffsets(sources.map((sm) => sm.mesh));
    const stale = idMeshes.length !== sources.length || idMeshes.some((m, i) => m.source !== sources[i] || m.editable !== sources[i]!.mesh || m.offset !== offsets[i] || m.shown !== sources[i]!.shown);
    if (!stale) return;
    disposeMeshes();
    idMeshes = sources.map((source, i) => {
      const colors = buildColorAttribute(source.mesh, offsets[i]!);
      const build = (index: BufferAttribute): BufferGeometry => {
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', source.buffers.get('position')!);
        geometry.setAttribute('elementColor', colors);
        geometry.setIndex(index);
        return geometry;
      };
      const visibleGeometry = build(source.shown.index!);
      const hiddenGeometry = build(source.hiddenShown.index!);
      const visible = makeIdMesh(visibleGeometry, materials.get(FrontSide)!);
      const hidden = makeIdMesh(hiddenGeometry, materials.get(FrontSide)!);
      passes.visible.scene.add(visible);
      passes.hidden.scene.add(hidden);
      return { source, editable: source.mesh, offset: offsets[i]!, shown: source.shown, visible, hidden, geometries: [visibleGeometry, hiddenGeometry] };
    });
  }

  const sideOf = (source: SessionMesh): Side => {
    const material = source.record.mesh.material;
    return (Array.isArray(material) ? material[0] : material)?.side ?? FrontSide;
  };

  function cameraKey(view: Camera, width: number, height: number): number[] {
    return [session.geometryVersion(), width, height, ...view.matrixWorld.elements, ...view.projectionMatrix.elements];
  }

  function drawPass(name: IdPass): RenderedPass {
    const pass = passes[name];
    const view = camera();
    view.updateMatrixWorld();
    renderer.getDrawingBufferSize(size);
    const key = cameraKey(view, size.x, size.y);
    syncMeshes();
    if (pass.key && pass.key.length === key.length && pass.key.every((value, i) => value === key[i])) return pass;
    if (pass.target.width !== size.x || pass.target.height !== size.y) pass.target.setSize(size.x, size.y);
    for (const idMesh of idMeshes) {
      idMesh.source.record.mesh.updateWorldMatrix(true, false);
      const material = materials.get(sideOf(idMesh.source))!;
      for (const mesh of [idMesh.visible, idMesh.hidden]) {
        mesh.material = material;
        mesh.matrixWorld.copy(idMesh.source.record.mesh.matrixWorld);
      }
    }
    const previousTarget = renderer.getRenderTarget();
    const previousColor = renderer.getClearColor(new Color());
    const previousAlpha = renderer.getClearAlpha();
    const previousAutoClear = renderer.autoClear;
    renderer.setRenderTarget(pass.target);
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = true;
    renderer.render(pass.scene, view);
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousColor, previousAlpha);
    renderer.autoClear = previousAutoClear;
    pass.key = key;
    return pass;
  }

  // Device pixels, counted from the top-left, for a rectangle of the canvas given in CSS pixels.
  function read(pass: RenderedPass, left: number, top: number, width: number, height: number): IdPixels {
    const x = Math.max(0, Math.min(pass.target.width, left));
    const y = Math.max(0, Math.min(pass.target.height, top));
    const w = Math.max(0, Math.min(pass.target.width - x, width - (x - left)));
    const h = Math.max(0, Math.min(pass.target.height - y, height - (y - top)));
    const data = new Uint8Array(w * h * 4);
    if (w > 0 && h > 0) renderer.readRenderTargetPixels(pass.target, x, pass.target.height - y - h, w, h, data);
    return { width: w, height: h, data };
  }

  const scaleOf = (pass: RenderedPass): number => pass.target.width / Math.max(1, canvas.clientWidth);

  return {
    pickAt(canvasX, canvasY, name, reachPx = CLICK_REACH_PX) {
      const pass = drawPass(name);
      const scale = scaleOf(pass);
      const x = Math.floor(canvasX * scale);
      const y = Math.floor(canvasY * scale);
      const reach = Math.ceil(reachPx * scale);
      const left = Math.max(0, x - reach);
      const top = Math.max(0, y - reach);
      const pixels = read(pass, left, top, 2 * reach + 1 - (left - (x - reach)), 2 * reach + 1 - (top - (y - reach)));
      return pickNearestId(pixels, x - left, y - top, reach);
    },
    pickInMask(mask) {
      if (mask.width === 0 || mask.height === 0) return new Set();
      const pass = drawPass('visible');
      const scale = scaleOf(pass);
      const left = Math.floor(mask.x * scale);
      const top = Math.floor(mask.y * scale);
      const pixels = read(pass, left, top, Math.ceil((mask.x + mask.width) * scale) - left, Math.ceil((mask.y + mask.height) * scale) - top);
      return collectIdsInMask(pixels, { x: left, y: top }, mask, scale);
    },
    visibleTexture: () => drawPass('visible').target.texture,
    dispose() {
      disposeMeshes();
      materials.forEach((material) => material.dispose());
      passes.visible.target.dispose();
      passes.hidden.target.dispose();
    },
  };
}
