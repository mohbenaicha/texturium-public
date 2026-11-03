import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  OrthographicCamera,
  RedFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  type WebGLRenderer,
} from 'three';
import { buildElementOffsets } from '../model/elementIds';
import { createOverlayMesh } from '../../viewport/overlayMesh';
import type { EditSession } from './editCommands';
import type { ElementIdTarget } from './elementIdTarget';
import type { SessionMesh } from './sessionState';

export interface SelectionLook {
  update(): void; // after any change of the session: tint, green hidden parts and the outline's selection table follow it
  drawOutline(): void; // after the scene was drawn: the orange silhouette of the selection
  dispose(): void;
}

interface SelectionLookOptions {
  renderer: WebGLRenderer;
  session: Pick<EditSession, 'meshes' | 'selection'>;
  idTarget: Pick<ElementIdTarget, 'visibleTexture'>;
}

const ORANGE = 0xff8a1f;
const HIDDEN_GREEN = 0x3ddc84;
const LOOKUP_WIDTH = 2048;

const OUTLINE_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// A pixel is on the outline when it and a neighbour one device-pixel-ratio away disagree about being part of the selection: about 2 px wide.
const OUTLINE_FRAGMENT = `
uniform sampler2D ids;
uniform sampler2D selected;
uniform vec2 texel;
uniform vec2 lookupSize;
uniform vec3 color;
varying vec2 vUv;
float selectedAt(vec2 uv) {
  vec4 c = floor(texture2D(ids, uv) * 255.0 + 0.5);
  float id = c.r + c.g * 256.0 + c.b * 65536.0;
  if (id < 0.5) return 0.0;
  vec2 p = vec2(mod(id, lookupSize.x) + 0.5, floor(id / lookupSize.x) + 0.5) / lookupSize;
  return texture2D(selected, p).r > 0.5 ? 1.0 : 0.0;
}
void main() {
  float here = selectedAt(vUv);
  float differs = 0.0;
  differs = max(differs, abs(selectedAt(vUv + vec2(texel.x, 0.0)) - here));
  differs = max(differs, abs(selectedAt(vUv - vec2(texel.x, 0.0)) - here));
  differs = max(differs, abs(selectedAt(vUv + vec2(0.0, texel.y)) - here));
  differs = max(differs, abs(selectedAt(vUv - vec2(0.0, texel.y)) - here));
  differs = max(differs, abs(selectedAt(vUv + texel) - here));
  differs = max(differs, abs(selectedAt(vUv - texel) - here));
  differs = max(differs, abs(selectedAt(vUv + vec2(texel.x, -texel.y)) - here));
  differs = max(differs, abs(selectedAt(vUv + vec2(-texel.x, texel.y)) - here));
  if (differs < 0.5) discard;
  gl_FragColor = vec4(color, 1.0);
}`;

interface MeshOverlays {
  source: SessionMesh;
  hidden: Mesh;
  tint: Mesh;
  tintGeometry: BufferGeometry;
}

const sameSet = (a: ReadonlySet<number>, b: ReadonlySet<number>): boolean => a.size === b.size && [...a].every((value) => b.has(value));

/** R8, R11: orange tint and outline for the selection, translucent green for hidden elements. */
export function createSelectionLook({ renderer, session, idTarget }: SelectionLookOptions): SelectionLook {
  const hiddenMaterial = new MeshBasicMaterial({ color: HIDDEN_GREEN, transparent: true, opacity: 0.35, depthWrite: false, side: DoubleSide, toneMapped: false });
  const tintMaterial = new MeshBasicMaterial({
    color: ORANGE,
    transparent: true,
    opacity: 0.25,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  let overlays: MeshOverlays[] = [];
  let shownSelection = new Set<number>();
  let selectionDirty = true;

  const lookup = { texture: new DataTexture(new Uint8Array(LOOKUP_WIDTH), LOOKUP_WIDTH, 1, RedFormat, UnsignedByteType), size: new Vector2(LOOKUP_WIDTH, 1) };
  lookup.texture.minFilter = NearestFilter;
  lookup.texture.magFilter = NearestFilter;
  lookup.texture.needsUpdate = true;

  const outlineMaterial = new ShaderMaterial({
    vertexShader: OUTLINE_VERTEX,
    fragmentShader: OUTLINE_FRAGMENT,
    uniforms: {
      ids: { value: null },
      selected: { value: lookup.texture },
      texel: { value: new Vector2(1, 1) },
      lookupSize: { value: lookup.size },
      color: { value: { r: 1, g: 0.54, b: 0.12 } },
    },
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const outlineGeometry = new BufferGeometry();
  outlineGeometry.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const outlineQuad = new Mesh(outlineGeometry, outlineMaterial);
  outlineQuad.frustumCulled = false;
  const outlineScene = new Scene();
  outlineScene.add(outlineQuad);
  const outlineCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const removeOverlays = (): void => {
    for (const overlay of overlays) {
      overlay.hidden.removeFromParent();
      overlay.tint.removeFromParent();
      overlay.tintGeometry.dispose();
    }
    overlays = [];
  };

  const buildOverlays = (): void => {
    removeOverlays();
    overlays = session.meshes().map((source) => {
      const hidden = createOverlayMesh(source.record.mesh, hiddenMaterial);
      hidden.geometry = source.hiddenShown;
      hidden.renderOrder = 2;
      const tintGeometry = new BufferGeometry();
      tintGeometry.setAttribute('position', source.buffers.get('position')!);
      tintGeometry.setIndex(new BufferAttribute(new Uint32Array(0), 1));
      const tint = createOverlayMesh(source.record.mesh, tintMaterial);
      tint.geometry = tintGeometry;
      tint.renderOrder = 3;
      tint.frustumCulled = false; // a moved selection can leave the sphere computed from the positions it started with
      source.record.mesh.add(hidden, tint);
      return { source, hidden, tint, tintGeometry };
    });
    selectionDirty = true;
  };

  function rebuildTintIndex(overlay: MeshOverlays, offset: number, selection: ReadonlySet<number>): void {
    const { mesh } = overlay.source;
    let index = overlay.tintGeometry.index;
    if (index === null || index.array.length < mesh.index.length) {
      overlay.tintGeometry.dispose(); // three frees a replaced index buffer only with the geometry's; the shared positions upload again once
      index = new BufferAttribute(new Uint32Array(mesh.index.length), 1);
      overlay.tintGeometry.setIndex(index);
    }
    const target = index.array as Uint32Array; // the index keeps its buffer between selections: only the draw range follows the selection
    let count = 0;
    for (let t = 0; t < mesh.elementOfTriangle.length; t += 1) {
      if (mesh.hidden[t] === 1 || !selection.has(offset + mesh.elementOfTriangle[t]!)) continue;
      target[count] = mesh.index[3 * t]!;
      target[count + 1] = mesh.index[3 * t + 1]!;
      target[count + 2] = mesh.index[3 * t + 2]!;
      count += 3;
    }
    index.needsUpdate = true;
    overlay.tintGeometry.setDrawRange(0, count);
  }

  function rebuildLookup(total: number, selection: ReadonlySet<number>): void {
    const rows = Math.max(1, Math.ceil((total + 1) / LOOKUP_WIDTH));
    const data = new Uint8Array(LOOKUP_WIDTH * rows);
    for (const id of selection) data[id] = 255;
    lookup.texture.dispose();
    lookup.texture = new DataTexture(data, LOOKUP_WIDTH, rows, RedFormat, UnsignedByteType);
    lookup.texture.minFilter = NearestFilter;
    lookup.texture.magFilter = NearestFilter;
    lookup.texture.needsUpdate = true;
    lookup.size.set(LOOKUP_WIDTH, rows);
    outlineMaterial.uniforms['selected']!.value = lookup.texture;
  }

  return {
    update() {
      const sources = session.meshes();
      const stale = overlays.length !== sources.length || overlays.some((overlay, i) => overlay.source !== sources[i] || overlay.hidden.geometry !== sources[i]!.hiddenShown);
      if (stale) buildOverlays();
      const selection = session.selection();
      if (!selectionDirty && sameSet(selection, shownSelection)) return;
      const offsets = buildElementOffsets(sources.map((sm) => sm.mesh));
      overlays.forEach((overlay, i) => rebuildTintIndex(overlay, offsets[i]!, selection));
      rebuildLookup(sources.reduce((sum, sm) => sum + sm.mesh.elementCount, 0), selection);
      shownSelection = new Set(selection);
      selectionDirty = false;
    },
    drawOutline() {
      if (shownSelection.size === 0) return;
      const size = renderer.getDrawingBufferSize(new Vector2());
      const ratio = renderer.getPixelRatio();
      outlineMaterial.uniforms['ids']!.value = idTarget.visibleTexture();
      (outlineMaterial.uniforms['texel']!.value as Vector2).set(ratio / size.x, ratio / size.y);
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      renderer.render(outlineScene, outlineCamera);
      renderer.autoClear = autoClear;
    },
    dispose() {
      removeOverlays();
      hiddenMaterial.dispose();
      tintMaterial.dispose();
      lookup.texture.dispose();
      outlineMaterial.dispose();
      outlineGeometry.dispose();
    },
  };
}
