import type { BrushTileRecord } from '../../projection/engine';
import { storeFailure, type StoreResult } from '../storeError';

export type SetTile = BrushTileRecord & { setId: string };

const TILE_VALUES = 64 * 64;
const TILE_BYTES = TILE_VALUES * 2;
const HEADER_AFTER_ID = 1 + 4 + 4; // layer u8, tx u32, ty u32

/** The edited tiles of all sets one after another: u16 id length, id (UTF-8), u8 layer, u32 tx, u32 ty, 4096 u16 half floats; little-endian. */
export function encodeBrushTiles(tiles: readonly SetTile[]): Uint8Array {
  const encoder = new TextEncoder();
  const ids = tiles.map((tile) => encoder.encode(tile.setId));
  const total = tiles.reduce((sum, _tile, index) => sum + 2 + ids[index]!.length + HEADER_AFTER_ID + TILE_BYTES, 0);
  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer);
  let at = 0;
  tiles.forEach((tile, index) => {
    const id = ids[index]!;
    view.setUint16(at, id.length, true);
    bytes.set(id, at + 2);
    at += 2 + id.length;
    view.setUint8(at, tile.layerIndex);
    view.setUint32(at + 1, tile.tx, true);
    view.setUint32(at + 5, tile.ty, true);
    at += HEADER_AFTER_ID;
    for (let i = 0; i < TILE_VALUES; i += 1) view.setUint16(at + i * 2, tile.halfFloats[i]!, true);
    at += TILE_BYTES;
  });
  return bytes;
}

const cutOff = () => storeFailure('corrupt', 'The brush tile file is cut off or damaged.');

export function decodeBrushTiles(bytes: Uint8Array): StoreResult<SetTile[]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const tiles: SetTile[] = [];
  let at = 0;
  while (at < bytes.byteLength) {
    if (at + 2 > bytes.byteLength) return cutOff();
    const idLength = view.getUint16(at, true);
    at += 2;
    if (at + idLength + HEADER_AFTER_ID + TILE_BYTES > bytes.byteLength) return cutOff();
    let setId: string;
    try {
      setId = decoder.decode(bytes.subarray(at, at + idLength));
    } catch {
      return cutOff();
    }
    at += idLength;
    const layerIndex = view.getUint8(at);
    const tx = view.getUint32(at + 1, true);
    const ty = view.getUint32(at + 5, true);
    at += HEADER_AFTER_ID;
    const halfFloats = new Uint16Array(TILE_VALUES);
    for (let i = 0; i < TILE_VALUES; i += 1) halfFloats[i] = view.getUint16(at + i * 2, true);
    at += TILE_BYTES;
    tiles.push({ setId, layerIndex, tx, ty, size: 64, halfFloats });
  }
  return { ok: true, value: tiles };
}
