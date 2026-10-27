import type { BlobStore } from '../storage/BlobStore';

export interface SerialQueue {
  run<T>(job: () => Promise<T>): Promise<T>;
}

function createSerialQueue(): SerialQueue {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    run(job) {
      const result = tail.then(job);
      tail = result.catch(() => undefined); // a failed job does not stop the ones behind it
      return result;
    },
  };
}

const queues = new WeakMap<BlobStore, SerialQueue>();

/**
 * The one queue of a blob store's picture-file work (textures R12, R17): a bake writes its file and then commits its record, and a sweep lists the files
 * and reads the records; run apart they could see the file without its record. Whoever holds the store's files runs through it, one job at a time.
 */
export function pictureFileQueueOf(blobs: BlobStore): SerialQueue {
  let queue = queues.get(blobs);
  if (queue === undefined) {
    queue = createSerialQueue();
    queues.set(blobs, queue);
  }
  return queue;
}
