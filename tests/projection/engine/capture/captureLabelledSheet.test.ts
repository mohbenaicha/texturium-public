import { BufferAttribute, BufferGeometry, MeshBasicMaterial, Vector3, type Mesh, type Scene, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { captureLabelledSheet, paintLabelBands, SHEET_LABELS } from '../../../../src/projection/engine/capture/captureLabelledSheet';
import { MASK_ATLAS_BACKGROUND } from '../../../../src/projection/engine/capture/captureTypes';
import { computeLabelledSheetLayout } from '../../../../src/projection/engine/capture/layout/labelledSheetLayout';
import type { LoadedModel } from '../../../../src/projection/engine/model/modelTypes';
import { createCameraRecord, createFakeRenderer } from '../../../support/fakeRenderer';

const renderer = { capabilities: { maxTextureSize: 8192 } } as unknown as WebGLRenderer;
const bitmap = { width: 4, height: 4, close: () => undefined } as unknown as ImageBitmap;
const cameras = Array.from({ length: 6 }, (_, i) => createCameraRecord(`core-${i}`));

function modelWith(uvSource: LoadedModel['meshRecord']['uvSource']): LoadedModel {
  const geometry = new BufferGeometry();
  if (uvSource !== 'none') geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1]), 2));
  return { geometry, meshRecord: { id: 'm', name: 'm', vertexCount: 0, triangleCount: 0, uvSource }, bounds: { center: new Vector3(), radius: 1 } };
}

describe('paintLabelBands (mask-generation R6)', () => {
  const makeContext = () => {
    const log: { op: string; value?: string; style?: string; x?: number; y?: number }[] = [];
    let fill = '';
    const context = {
      set fillStyle(value: string) {
        fill = value;
      },
      get fillStyle() {
        return fill;
      },
      font: '',
      textAlign: '',
      textBaseline: '',
      fillRect: (x: number, y: number) => void log.push({ op: 'rect', style: fill, x, y }),
      fillText: (value: string, x: number, y: number) => void log.push({ op: 'text', value, style: fill, x, y }),
    };
    return { context, log };
  };

  it('mask-generation R6 each band is a dark rectangle with its view name in light text, in the order front, right, back, left, top, bottom', () => {
    const layout = computeLabelledSheetLayout(1536);
    const { context, log } = makeContext();
    paintLabelBands(context as unknown as CanvasRenderingContext2D, layout, SHEET_LABELS);
    expect(log.filter((entry) => entry.op === 'text').map((entry) => entry.value)).toEqual(['front', 'right', 'back', 'left', 'top', 'bottom']);
    expect(log.filter((entry) => entry.op === 'rect')).toHaveLength(6);
    const first = log.find((entry) => entry.op === 'rect')!;
    const text = log.find((entry) => entry.op === 'text')!;
    expect(first.style).not.toBe(text.style); // light text on a dark band
    expect(text.x).toBe(layout.cells[0]!.band.x + layout.cellPx / 2); // centred over its view
  });
});

describe('captureLabelledSheet (mask-generation R6)', () => {
  it('mask-generation R6 a model without UVs is refused before anything is drawn', async () => {
    const result = await captureLabelledSheet(renderer, modelWith('none'), bitmap, cameras, SHEET_LABELS, { maxSidePx: 1024 });
    expect(!result.ok && result.error.code).toBe('no-uvs');
  });

  it('mask-generation R6 the sheet needs six cameras and six labels', async () => {
    const result = await captureLabelledSheet(renderer, modelWith('file'), bitmap, cameras.slice(0, 5), SHEET_LABELS, { maxSidePx: 1024 });
    expect(!result.ok && result.error.code).toBe('internal');
    const labels = await captureLabelledSheet(renderer, modelWith('file'), bitmap, cameras, ['front'], { maxSidePx: 1024 });
    expect(!labels.ok && labels.error.code).toBe('internal');
  });

  it('mask-generation R6 the six views are drawn unlit from the albedo image on mid grey', async () => {
    const drawn: Mesh[] = [];
    const clears: number[] = [];
    const { renderer: fake } = createFakeRenderer();
    fake.capabilities = { maxTextureSize: 8192 } as typeof fake.capabilities;
    fake.setClearColor = ((color: number) => void clears.push(color)) as typeof fake.setClearColor;
    fake.render = ((scene: Scene) => void drawn.push(scene.children[0] as Mesh)) as typeof fake.render;
    await captureLabelledSheet(fake, modelWith('file'), bitmap, cameras, SHEET_LABELS, { maxSidePx: 1024 }); // encoding fails here: no OffscreenCanvas
    expect(drawn).toHaveLength(6);
    const material = drawn[0]!.material as MeshBasicMaterial;
    expect(material).toBeInstanceOf(MeshBasicMaterial);
    expect(material.map?.image).toBe(bitmap);
    expect(clears[0]).toBe(MASK_ATLAS_BACKGROUND);
  });

  it('mask-generation R6 a sheet larger than the graphics card can draw is refused', async () => {
    const small = { capabilities: { maxTextureSize: 128 } } as unknown as WebGLRenderer;
    const result = await captureLabelledSheet(small, modelWith('file'), bitmap, cameras, SHEET_LABELS, { maxSidePx: 1024 });
    expect(!result.ok && result.error.code).toBe('atlas-size-unsupported');
  });
});
