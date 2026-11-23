import type { Color } from 'three';
import { engineFailure, type Result } from '../errors';

export const MAX_EXISTING_PALETTE = 32;
export const NO_MASK_LABEL = 255; // a texel with no mask shows the background

export interface ExistingLabels {
  labels: Uint8Array; // sizePx squared, one byte per texel: a palette label or 255
  palette: ReadonlyArray<{ label: number; hex: string }>; // up to 32 entries
}

const OK: Result<void> = { ok: true, value: undefined };

// Engine R57: refuses a palette over 32 entries or empty, a label the palette does not hold (255 apart), and labels that are not sizePx squared.
export function validateExistingLabels(input: ExistingLabels, sizePx: number): Result<void> {
  const { labels, palette } = input;
  if (palette.length === 0 || palette.length > MAX_EXISTING_PALETTE) return engineFailure('internal', `The palette needs 1 to ${MAX_EXISTING_PALETTE} entries.`);
  if (labels.length !== sizePx * sizePx) return engineFailure('internal', 'The labels are not the size of the picture squared.');
  const known = new Set(palette.map((entry) => entry.label));
  for (const label of labels) if (label !== NO_MASK_LABEL && !known.has(label)) return engineFailure('internal', `Label ${label} is not in the palette.`);
  return OK;
}

/** The palette as the shader's 32-entry array, label k at slot k; the rest black. Colours are three.js colours, so the hex is read as sRGB and held linear. */
export function paletteToUniform(palette: ExistingLabels['palette'], colours: Color[]): void {
  for (const colour of colours) colour.set(0x000000);
  for (const entry of palette) colours[entry.label]?.set(entry.hex);
}
