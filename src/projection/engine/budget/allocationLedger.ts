// Exact GPU allocation ledger (port of research/poc/memory.js). The browser has no VRAM query,
// so every texture and buffer the engine creates is recorded here with its byte size.
type TextureFormat ='R8' | 'R16F' | 'RG16F' | 'R32F' | 'RGBA8' | 'RGBA16F' | 'RGBA32F' | 'D24' | 'D32F';

interface TextureSpec {
  width: number;
  height: number;
  layers?: number;
  format: TextureFormat;
  mips?: boolean;
}

interface LedgerEntry {
  name: string;
  bytes: number;
  format: TextureFormat | 'raw';
  note?: string;
}

const BYTES_PER_TEXEL: Record<TextureFormat, number> = {
  R8: 1,
  R16F: 2,
  RG16F: 4,
  R32F: 4,
  RGBA8: 4,
  RGBA16F: 8,
  RGBA32F: 16,
  D24: 4, // 24-bit depth is stored in 4 bytes
  D32F: 4,
};

const MIB = 1024 * 1024;

function assertPositiveInteger(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${label} must be a positive integer, got ${value}`);
  }
}

export function bytesForTexture({ width, height, layers = 1, format, mips = false }: TextureSpec): number {
  assertPositiveInteger(width, 'width');
  assertPositiveInteger(height, 'height');
  assertPositiveInteger(layers, 'layers');
  const levels = mips ? Math.floor(Math.log2(Math.max(width, height))) + 1 : 1;
  let texels = 0;
  for (let level = 0; level < levels; level += 1) {
    texels += Math.max(1, width >> level) * Math.max(1, height >> level);
  }
  return texels * layers * BYTES_PER_TEXEL[format];
}

export class AllocationLedger {
  private readonly live = new Map<string, LedgerEntry>();
  private total = 0;
  private peak = 0;

  get totalBytes(): number {
    return this.total;
  }

  get totalMiB(): number {
    return this.total / MIB;
  }

  get peakBytes(): number {
    return this.peak;
  }

  track(name: string, spec: TextureSpec, note?: string): void {
    this.add({ name, bytes: bytesForTexture(spec), format: spec.format, ...(note === undefined ? {} : { note }) });
  }

  trackBytes(name: string, bytes: number, note?: string): void {
    if (!Number.isFinite(bytes) || bytes < 0) throw new RangeError(`bytes must be a non-negative number, got ${bytes}`);
    this.add({ name, bytes, format: 'raw', ...(note === undefined ? {} : { note }) });
  }

  untrack(name: string): boolean {
    const entry = this.live.get(name);
    if (!entry) return false;
    this.live.delete(name);
    this.total -= entry.bytes;
    return true;
  }

  clear(): void {
    this.live.clear();
    this.total = 0;
  }

  entries(): readonly LedgerEntry[] {
    return [...this.live.values()];
  }

  wouldExceed(extraBytes: number, budgetBytes: number): boolean {
    return this.total + extraBytes > budgetBytes;
  }

  private add(entry: LedgerEntry): void {
    if (this.live.has(entry.name)) throw new Error(`ledger already tracks "${entry.name}"`);
    this.live.set(entry.name, entry);
    this.total += entry.bytes;
    if (this.total > this.peak) this.peak = this.total;
  }
}
