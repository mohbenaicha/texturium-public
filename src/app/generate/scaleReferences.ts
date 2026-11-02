import type { Result } from '../../generation';

// Generate R29: the references as they are sent: each one scaled down to the reference size, or untouched for Original (null).
export async function scaleReferences(references: Blob[], maxPx: number | null, scaleImage: (image: Blob, maxPx: number) => Promise<Result<Blob, string>>): Promise<Result<Blob[], string>> {
  if (maxPx === null) return { ok: true, value: references };
  const sent: Blob[] = [];
  for (const reference of references) {
    const scaled = await scaleImage(reference, maxPx);
    if (!scaled.ok) return scaled;
    sent.push(scaled.value);
  }
  return { ok: true, value: sent };
}
