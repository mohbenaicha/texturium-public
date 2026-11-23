import { describe, expect, it } from 'vitest';
import { validateExistingLabels } from '../../../../src/projection/engine/session/existingLabels';

const entry = (label: number) => ({ label, hex: `#${(label * 7 + 16).toString(16).padStart(2, '0')}2040` });
const palette = (count: number) => Array.from({ length: count }, (_, k) => entry(k));

describe('validateExistingLabels (engine R57)', () => {
  it('engine R57 accepts a 32-entry palette with labels 0..31 and 255 (no mask), the size squared', () => {
    const labels = new Uint8Array(16).map((_, i) => (i % 2 === 0 ? 31 : 255));
    expect(validateExistingLabels({ labels, palette: palette(32) }, 4)).toEqual({ ok: true, value: undefined });
  });

  it('engine R57 refuses a 33-entry palette', () => {
    const result = validateExistingLabels({ labels: new Uint8Array(16), palette: palette(33) }, 4);
    expect(!result.ok && result.error.code).toBe('internal');
  });

  it('engine R57 refuses a label the palette does not hold and a label array that is not size squared', () => {
    expect(validateExistingLabels({ labels: new Uint8Array(16).fill(5), palette: palette(3) }, 4).ok).toBe(false);
    expect(validateExistingLabels({ labels: new Uint8Array(15), palette: palette(3) }, 4).ok).toBe(false);
  });

  it('engine R57 refuses an empty palette', () => {
    expect(validateExistingLabels({ labels: new Uint8Array(16).fill(255), palette: [] }, 4).ok).toBe(false);
  });
});
