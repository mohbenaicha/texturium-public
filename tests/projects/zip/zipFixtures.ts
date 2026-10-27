import { brushTile, bytes, createTestStore, sampleNewProject, sampleNewSet, type TestStore } from '../store/storeFixtures';

/** A byte sink that keeps what is written to it, optionally failing on the nth write. */
export function collectingSink(options: { failOnWrite?: number } = {}): { sink: WritableStream<Uint8Array>; bytes(): Uint8Array; writes(): number } {
  const chunks: Uint8Array[] = [];
  let writes = 0;
  const sink = new WritableStream<Uint8Array>({
    write(chunk) {
      writes += 1;
      if (writes === options.failOnWrite) throw new Error('disk full');
      chunks.push(chunk.slice());
    },
  });
  return {
    sink,
    writes: () => writes,
    bytes() {
      const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
      let at = 0;
      for (const chunk of chunks) {
        out.set(chunk, at);
        at += chunk.length;
      }
      return out;
    },
  };
}

/** A stream that hands out the bytes in pieces of `pieceSize`. */
export function streamOf(data: Uint8Array, pieceSize = 4096): ReadableStream<Uint8Array> {
  let at = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at >= data.length) return controller.close();
      controller.enqueue(data.slice(at, at + pieceSize));
      at += pieceSize;
    },
  });
}

/** A store holding project `id-1` with a reference image, two sets, a picture baked from one (applied to the material "Body") and edited tiles, plus the files each points to. */
export async function storeWithFullProject(): Promise<TestStore & { projectId: string }> {
  const test = await createTestStore();
  const created = await test.store.createProject(sampleNewProject({ generate: { ...sampleNewProject().generate, referenceImages: [{ id: 'r1', blobKey: 'refs/r1.png', name: 'ref.png', width: 8, height: 8 }] } }));
  if (!created.ok) throw new Error('create failed');
  const projectId = created.value.id;
  await test.store.writeBlob(projectId, 'refs/r1.png', bytes(7, 7, 7));
  for (const setId of ['set-1', 'set-2']) {
    await test.store.writeBlob(projectId, `sets/${setId}/returned.png`, bytes(...Array.from({ length: 300 }, (_, i) => (i * (setId === 'set-1' ? 3 : 5)) % 256)));
    await test.store.saveSet(projectId, sampleNewSet(setId));
  }
  const baked = await test.store.saveBake('set-1', bytes(9, 8, 7, 6), 512);
  if (!baked.ok) throw new Error('bake failed');
  await test.store.applyPicture(projectId, baked.value.id, [{ materialIndex: 0, materialName: 'Body' }]);
  await test.store.saveBrushTiles('set-1', [brushTile(0, 1, 2, 0x3800), brushTile(3, 0, 0, 0x4000)]);
  await test.store.saveBrushTiles('set-2', [brushTile(1, 5, 5, 0x3400)]);
  await test.store.saveThumbnail(projectId, bytes(255, 216, 255));
  return { ...test, projectId };
}
