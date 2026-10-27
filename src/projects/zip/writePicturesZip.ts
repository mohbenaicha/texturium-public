import { Zip, ZipPassThrough } from 'fflate';
import { storeFailure, type StoreResult } from '../storeError';

export interface NamedPicture {
  name: string;
  blob: Blob;
}

const CHUNK_BYTES = 64 * 1024;

// A name cannot carry a folder or climb out of the zip.
const safeName = (name: string): string => name.replace(/[\\/]/g, '_').replace(/\.\.+/g, '_').replace(/[\u0000-\u001f]/g, '_');

// The first use keeps the name; the next ones become name-2, name-3 (before the extension) and skip any name already taken.
function uniqueNames(files: readonly NamedPicture[]): string[] {
  const taken = new Set<string>();
  return files.map((file) => {
    const name = safeName(file.name);
    const dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const extension = dot > 0 ? name.slice(dot) : '';
    let candidate = name;
    for (let number = 2; taken.has(candidate); number += 1) candidate = `${stem}-${number}${extension}`;
    taken.add(candidate);
    return candidate;
  });
}

/** Writes the pictures as a stored (not compressed: PNG is already) zip into `sink`, one chunk at a time. */
export async function writePicturesZip(files: readonly NamedPicture[], sink: WritableStream<Uint8Array>): Promise<StoreResult<void>> {
  const writer = sink.getWriter();
  let sinkFailure: unknown;
  const written: Promise<void>[] = [];
  const zip = new Zip((error, chunk) => {
    if (error) sinkFailure = error;
    else written.push(writer.write(chunk).catch((cause: unknown) => void (sinkFailure ??= cause)));
  });
  try {
    const names = uniqueNames(files);
    for (const [index, file] of files.entries()) {
      const entry = new ZipPassThrough(names[index]!);
      zip.add(entry);
      const bytes = new Uint8Array(await file.blob.arrayBuffer());
      for (let at = 0; at < bytes.length; at += CHUNK_BYTES) {
        entry.push(bytes.subarray(at, at + CHUNK_BYTES), false);
        await writer.ready;
        if (sinkFailure !== undefined) throw sinkFailure;
      }
      entry.push(new Uint8Array(0), true);
    }
    zip.end();
    await Promise.all(written);
    if (sinkFailure !== undefined) throw sinkFailure;
    await writer.close();
    return { ok: true, value: undefined };
  } catch {
    await writer.abort().catch(() => undefined);
    return storeFailure('aborted', 'The zip could not be written.');
  }
}
