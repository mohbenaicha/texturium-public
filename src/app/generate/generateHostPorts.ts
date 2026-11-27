// The app's functions behind the Generate panel's host: the flows, the engine, the codecs, the matching data and the clock. Tests replace them.
import { fingerprintImage, makeImagePreview, scaleImageToMaxSide } from '../../generation';
import { createBrowserNormalWork } from '../../generation/normal/runNormalWork';
import { createWorkerEmbedder } from '../../materialMasks';
import { loadBaseMaterials } from '../../materialMasks/table/loadBaseMaterials';
import { loadMaterialVectors } from '../../materialMasks/table/loadMaterialVectors';
import {
  captureAtlas,
  captureLabelledSheet,
  chooseCameras,
  captureSheet,
  createDefaultLayerValues,
  createSession,
  ensureUvs,
  exportModelGlb,
  fitAuxGrid,
  fitSheet,
  loadModel,
  measureTrimRects,
  readUvMesh,
  validateReturned,
} from '../../projection/engine';
import { runGenerate, type GenerateDeps } from '../generateFlow';
import { runGenerateUvAction } from '../generateUvAction';
import { previewAtlas } from '../previewAtlas';
import { waitForPaint } from '../waitForPaint';
import type { CustomGenerateDeps } from './customTypes';
import { decodePixelPicture, encodePixelPicture } from './normalPictureCodec';
import { previewMaskAtlas } from './previewMaskAtlas';
import { runCustomGenerate } from './runCustomGenerate';
import { runMaskCustomGenerate } from './runMaskCustomGenerate';
import { runMaskGenerate } from './runMaskGenerate';
import { runNormalGenerate, type NormalPixelDeps } from './runNormalGenerate';
import type { MaskMatchingDeps } from './startMaskMatching';

export interface GenerateHostDeps {
  run: typeof runGenerate;
  runCustom: typeof runCustomGenerate;
  runNormal: typeof runNormalGenerate;
  runMask: typeof runMaskGenerate;
  runMaskCustom: typeof runMaskCustomGenerate;
  runUv: typeof runGenerateUvAction;
  previewAtlas: typeof previewAtlas;
  previewMaskAtlas: typeof previewMaskAtlas;
  maskMatching: MaskMatchingDeps; // mask-generation R12: the shipped table and vectors, and the embedder (which falls back to keywords on its own)
  engine: {
    chooseCameras: typeof chooseCameras;
    captureAtlas: typeof captureAtlas;
    captureLabelledSheet: typeof captureLabelledSheet;
    validateReturned: typeof validateReturned;
    createSession: typeof createSession;
    createDefaultLayerValues: typeof createDefaultLayerValues;
    loadModel: typeof loadModel;
    ensureUvs: typeof ensureUvs;
    exportModelGlb: typeof exportModelGlb;
  };
  customEngine: CustomGenerateDeps['engine'];
  normalPixels: Omit<NormalPixelDeps, 'readMesh'> & { readUvMesh: typeof readUvMesh }; // normal-map R7, R20: the mesh accessor, the off-thread work and the picture codec
  decodeImage: (blob: Blob) => Promise<ImageBitmap>;
  scaleImage: GenerateDeps['scaleImage'];
  fingerprintImage: GenerateDeps['fingerprintImage'];
  waitForPaint: GenerateDeps['waitForPaint'];
  makePreview: (image: Blob, maxSide: number) => Promise<Blob>;
  newId: () => string;
  now: () => Date;
}

export const defaultDeps: GenerateHostDeps = {
  run: runGenerate,
  runCustom: runCustomGenerate,
  runNormal: runNormalGenerate,
  runMask: runMaskGenerate,
  runMaskCustom: runMaskCustomGenerate,
  runUv: runGenerateUvAction,
  previewAtlas,
  previewMaskAtlas,
  maskMatching: { loadTable: loadBaseMaterials, loadVectors: loadMaterialVectors, embedder: createWorkerEmbedder() },
  engine: { chooseCameras, captureAtlas, captureLabelledSheet, validateReturned, createSession, createDefaultLayerValues, loadModel, ensureUvs, exportModelGlb },
  customEngine: { chooseCameras, measureTrimRects, fitSheet, fitAuxGrid, captureSheet, validateReturned, createSession, createDefaultLayerValues },
  normalPixels: { readUvMesh, work: createBrowserNormalWork(), decodePicture: decodePixelPicture, encodePicture: encodePixelPicture },
  decodeImage: (blob) => createImageBitmap(blob),
  scaleImage: scaleImageToMaxSide,
  fingerprintImage,
  waitForPaint,
  makePreview: makeImagePreview,
  newId: () => crypto.randomUUID(),
  now: () => new Date(),
};
