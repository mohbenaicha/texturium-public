// Loads the Node build of xatlasjs for tests (the app uses the browser build inside a Web Worker).
// @ts-expect-error xatlasjs ships no type declarations for its Node build
import { Api } from 'xatlasjs/dist/node/api.mjs';
// @ts-expect-error xatlasjs ships no type declarations for its Node build
import createXAtlasModule from 'xatlasjs/dist/node/xatlas.js';
import type { XAtlasApi } from '../../src/projection/engine/model/unwrapMesh';

export async function createNodeXAtlasApi(onProgress?: (mode: number, counter: number) => void): Promise<XAtlasApi> {
  const XAtlasApiClass = Api(createXAtlasModule);
  return new Promise((resolve) => {
    // the callback runs once the WASM module is ready; `api` is assigned by then
    const api: XAtlasApi = new XAtlasApiClass(() => resolve(api), undefined, onProgress);
  });
}
