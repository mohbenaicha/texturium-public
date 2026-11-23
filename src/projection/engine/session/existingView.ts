import { Color, DataTexture, LinearFilter, NearestFilter, NoColorSpace, RedFormat, RGBAFormat, SRGBColorSpace, UnsignedByteType, type ShaderMaterial } from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import { engineFailure, type Result } from '../errors';
import { resampleStart } from './resampleStart';
import { paletteToUniform, validateExistingLabels, type ExistingLabels } from './existingLabels';

const START_LEDGER_NAME = 'existing start image';
const LABELS_LEDGER_NAME = 'existing labels';
const OK: Result<void> = { ok: true, value: undefined };

// Engine R56, R57: the one resident start image (read by every bake in place and, with the existing view on, by the live blend) and the existing
// masks' labels. Display only: nothing here reaches a stored layer or the saved set. The textures are made when the view is first switched on.
export class ExistingView {
  private start: Uint8ClampedArray | null = null;
  private startSizePx = 0;
  private labels: (ExistingLabels & { sizePx: number }) | null = null;
  private startTexture: DataTexture | null = null;
  private labelsTexture: DataTexture | null = null;
  private on = false;

  constructor(
    private readonly live: ShaderMaterial,
    private readonly ledger: AllocationLedger,
  ) {}

  /** The start at `sizePx` for a bake: the resident image itself when it is that size, else a transient bilinear resample (R56); null when there is none. */
  startAtSize(sizePx: number): Uint8ClampedArray | null {
    return this.start === null ? null : resampleStart(this.start, this.startSizePx, sizePx);
  }

  /** True when there is something to show for the set kind: the start image (albedo set) or the labels (mask set). */
  get isAvailable(): boolean {
    return this.start !== null || this.labels !== null;
  }

  get isOn(): boolean {
    return this.on;
  }

  setStart(image: Uint8ClampedArray | null, sizePx: number): Result<void> {
    if (image !== null && image.length !== sizePx * sizePx * 4) return engineFailure('internal', 'The start image is not the size of its square.');
    this.releaseStart();
    this.start = image;
    this.startSizePx = image === null ? 0 : sizePx;
    this.refresh();
    return OK;
  }

  setLabels(input: ExistingLabels | null, sizePx: number): Result<void> {
    if (input !== null) {
      const valid = validateExistingLabels(input, sizePx);
      if (!valid.ok) return valid;
    }
    this.releaseLabels();
    this.labels = input === null ? null : { ...input, sizePx };
    this.refresh();
    return OK;
  }

  /** Display only: switching on with nothing to show changes nothing and is not an error. */
  setOn(on: boolean): void {
    this.on = on;
    this.refresh();
  }

  dispose(): void {
    this.releaseStart();
    this.releaseLabels();
    this.start = null;
    this.labels = null;
  }

  private refresh(): void {
    const { uniforms } = this.live;
    if (!this.isAvailable) this.on = false; // nothing to show: the switch cannot stay on (the toolbar would hold it on and disabled)
    let mode = 0;
    if (this.on && this.labels !== null) {
      this.labelsTexture ??= this.makeLabelsTexture(this.labels);
      uniforms.uExistingLabels!.value = this.labelsTexture;
      paletteToUniform(this.labels.palette, uniforms.uExistingPalette!.value as Color[]);
      mode = 2;
    } else if (this.on && this.start !== null) {
      this.startTexture ??= this.makeStartTexture(this.start, this.startSizePx);
      uniforms.uExisting!.value = this.startTexture;
      mode = 1;
    }
    uniforms.uExistingMode!.value = mode;
  }

  private makeStartTexture(image: Uint8ClampedArray, sizePx: number): DataTexture {
    const texture = new DataTexture(new Uint8Array(image.buffer as ArrayBuffer, image.byteOffset, image.length), sizePx, sizePx, RGBAFormat, UnsignedByteType); // shares the bytes, no copy
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    texture.generateMipmaps = false;
    texture.flipY = false;
    texture.needsUpdate = true;
    this.ledger.track(START_LEDGER_NAME, { width: sizePx, height: sizePx, format: 'RGBA8' });
    return texture;
  }

  private makeLabelsTexture({ labels, sizePx }: { labels: Uint8Array; sizePx: number }): DataTexture {
    const texture = new DataTexture(labels as Uint8Array<ArrayBuffer>, sizePx, sizePx, RedFormat, UnsignedByteType);
    texture.colorSpace = NoColorSpace;
    texture.minFilter = NearestFilter;
    texture.magFilter = NearestFilter;
    texture.generateMipmaps = false;
    texture.flipY = false;
    texture.unpackAlignment = 1;
    texture.needsUpdate = true;
    this.ledger.track(LABELS_LEDGER_NAME, { width: sizePx, height: sizePx, format: 'R8' });
    return texture;
  }

  private releaseStart(): void {
    if (this.startTexture === null) return;
    this.startTexture.dispose();
    this.startTexture = null;
    this.ledger.untrack(START_LEDGER_NAME);
  }

  private releaseLabels(): void {
    if (this.labelsTexture === null) return;
    this.labelsTexture.dispose();
    this.labelsTexture = null;
    this.ledger.untrack(LABELS_LEDGER_NAME);
  }
}
