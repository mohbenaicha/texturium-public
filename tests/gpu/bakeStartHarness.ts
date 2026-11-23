import { BufferGeometry } from 'three';
import { bakeTexture } from '../../src/projection/engine/reproject/bakeTexture';
import { buildHiddenTexelMask } from '../../src/hiddenMarks/buildHiddenTexelMask';
import { removeHiddenTriangles } from '../../src/hiddenMarks/removeHiddenTriangles';
import { prepareFixture, sha256Hex, snapshotLedger } from './bakeHarness';

const NEUTRAL = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
const RED = [200, 30, 30, 255];

export interface BakeStartSummary {
  ok: boolean;
  errorCode?: string;
  visibleTexels?: number; // texels under a visible triangle
  visibleUnreached?: number; // of those, no view reached them (touched is 0)
  hiddenTexels?: number;
  // fill off, red start, some triangles hidden
  offHiddenChanged?: number; // hidden texels whose pixel differs from the start
  offUnreachedChanged?: number; // visible unreached texels whose pixel differs from the start
  offTouchedOnUnreached?: number; // touched texels that no view reached... must be 0 (touched is only reached or filled)
  offReachedEqualsBlank?: number; // touched texels whose pixel differs from the same texel of a bake with no start at all
  // fill on
  onHiddenChanged?: number;
  onUnreachedChanged?: number; // visible unreached texels that took the fill (must be > 0)
  onTouchedPct?: number;
  // no start at all
  blankUnreachedNotBlack?: number; // visible unreached texels that are not opaque black with fill off
  hashOffFirst?: string;
  hashOffSecond?: string;
  ledgerBefore?: Record<string, number>;
  ledgerAfter?: Record<string, number>;
  startCopies?: number; // how many times the start image was copied by the bake call (the bake reads it in place)
}

const pixelEquals = (a: Uint8ClampedArray, ai: number, b: ArrayLike<number>, bi: number): boolean => a[ai] === b[bi] && a[ai + 1] === b[bi + 1] && a[ai + 2] === b[bi + 2] && a[ai + 3] === b[bi + 3];

// Engine R30, R18, R56: bakes a fixture with a red start and every seventh triangle hidden, with fill off and on, and with no start.
export async function bakeStartFixture(fileName: string, auxCount: number, sizePx: number): Promise<BakeStartSummary> {
  const prepared = await prepareFixture(fileName, auxCount);
  if ('errorCode' in prepared) return { ok: false, errorCode: prepared.errorCode };
  const { renderer, geometry: full, core, aux, ledger } = prepared;
  try {
    const triangles = (full.index ? full.index.count : full.getAttribute('position').count) / 3;
    const hidden = new Uint8Array(triangles);
    for (let t = 3; t < triangles; t += 7) hidden[t] = 1;
    const visible: BufferGeometry = removeHiddenTriangles(full, hidden);
    const hiddenTexels = buildHiddenTexelMask(full, hidden, sizePx);
    const allHidden = new Uint8Array(visible.index!.count / 3).fill(1);
    const visibleTexels = buildHiddenTexelMask(visible, allHidden, sizePx); // the texels under visible triangles
    if (hiddenTexels === null || visibleTexels === null) return { ok: false, errorCode: 'no-uv' };
    const start = new Uint8ClampedArray(sizePx * sizePx * 4);
    for (let t = 0; t < sizePx * sizePx; t += 1) start.set(RED, t * 4);
    const bake = (options: { fill?: boolean; start?: Uint8ClampedArray; hiddenTexels?: Uint8Array }) => bakeTexture(renderer, visible, core, aux.target.texture, NEUTRAL, sizePx, ledger, {}, undefined, undefined, options);
    const ledgerBefore = snapshotLedger(ledger);
    const off = bake({ fill: false, start, hiddenTexels });
    const offAgain = bake({ fill: false, start, hiddenTexels });
    const on = bake({ fill: true, start, hiddenTexels });
    const blank = bake({ fill: false });
    if (!off.ok || !offAgain.ok || !on.ok || !blank.ok) return { ok: false, errorCode: 'internal' };
    const summary: BakeStartSummary = {
      ok: true,
      visibleTexels: 0,
      visibleUnreached: 0,
      hiddenTexels: 0,
      offHiddenChanged: 0,
      offUnreachedChanged: 0,
      offTouchedOnUnreached: 0,
      offReachedEqualsBlank: 0,
      onHiddenChanged: 0,
      onUnreachedChanged: 0,
      blankUnreachedNotBlack: 0,
    };
    let onTouched = 0;
    for (let t = 0; t < sizePx * sizePx; t += 1) {
      const isHidden = hiddenTexels[t] === 1;
      const isVisible = visibleTexels[t] === 1 && !isHidden;
      const at = t * 4;
      if (isHidden) {
        summary.hiddenTexels! += 1;
        if (!pixelEquals(off.value.pixels, at, RED, 0)) summary.offHiddenChanged! += 1;
        if (!pixelEquals(on.value.pixels, at, RED, 0)) summary.onHiddenChanged! += 1;
      }
      if (on.value.touched[t] === 1) onTouched += 1;
      if (!isVisible) continue;
      summary.visibleTexels! += 1;
      if (off.value.touched[t] === 1) {
        if (!pixelEquals(off.value.pixels, at, blank.value.pixels, at)) summary.offReachedEqualsBlank! += 1;
        continue;
      }
      summary.visibleUnreached! += 1;
      if (!pixelEquals(off.value.pixels, at, RED, 0)) summary.offUnreachedChanged! += 1;
      if (!pixelEquals(on.value.pixels, at, RED, 0)) summary.onUnreachedChanged! += 1;
      if (!pixelEquals(blank.value.pixels, at, [0, 0, 0, 255], 0)) summary.blankUnreachedNotBlack! += 1;
    }
    summary.onTouchedPct = (onTouched / (sizePx * sizePx)) * 100;
    summary.hashOffFirst = await sha256Hex(off.value.pixels);
    summary.hashOffSecond = await sha256Hex(offAgain.value.pixels);
    summary.ledgerBefore = ledgerBefore;
    summary.ledgerAfter = snapshotLedger(ledger);
    return summary;
  } finally {
    prepared.dispose();
  }
}
