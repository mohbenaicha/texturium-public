import { WebGLRenderer } from 'three';
import { chooseCameras, DEFAULT_SELECTION_OPTIONS, ensureUvs, loadModel, type AtlasRecord, type CameraRecord, type SelectionRecord } from '../../src/projection/engine/index';
import { captureAtlas } from '../../src/projection/engine/capture/captureAtlas';

export interface AtlasExport {
  ok: boolean;
  errorCode?: string;
  errorMessage?: string;
  pngBase64?: string;
  atlas?: AtlasRecord;
  cameras?: CameraRecord[];
  selection?: SelectionRecord;
  uvSource?: string;
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  return btoa(binary);
}

// Fixture export: the atlas PNG the image model would be sent for a fixture model, with the camera and selection records it came from.
export async function exportAtlasFixture(fileName: string, atlasPx: number, minGainPct?: number): Promise<AtlasExport> {
  const bytes = await (await fetch(`/tests/fixtures/models/${fileName}`)).arrayBuffer();
  const loaded = await loadModel(bytes);
  if (!loaded.ok) return { ok: false, errorCode: loaded.error.code, errorMessage: loaded.error.message };
  const withUvs = await ensureUvs(loaded.value, { resolution: 2048, paddingTexels: 3 });
  if (!withUvs.ok) return { ok: false, errorCode: withUvs.error.code, errorMessage: withUvs.error.message };
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  try {
    const chosen = chooseCameras(renderer, withUvs.value, minGainPct === undefined ? DEFAULT_SELECTION_OPTIONS : { ...DEFAULT_SELECTION_OPTIONS, minGainPct });
    if (!chosen.ok) return { ok: false, errorCode: chosen.error.code, errorMessage: chosen.error.message };
    const captured = await captureAtlas(renderer, withUvs.value, chosen.value, atlasPx);
    if (!captured.ok) return { ok: false, errorCode: captured.error.code, errorMessage: captured.error.message };
    return {
      ok: true,
      pngBase64: await blobToBase64(captured.value.png),
      atlas: captured.value.atlas,
      cameras: captured.value.cameras,
      selection: chosen.value.selection,
      uvSource: withUvs.value.meshRecord.uvSource,
    };
  } finally {
    renderer.dispose();
  }
}
