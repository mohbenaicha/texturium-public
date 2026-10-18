import type { BlobStore } from '../../../src/projects/storage/BlobStore';

// The behaviour every BlobStore must have (R1). Plain async cases with no test-framework imports, so Vitest runs them against
// the in-memory store and Playwright runs the very same cases against OPFS inside the browser.
export interface ContractCase {
  name: string;
  run(store: BlobStore): Promise<void>;
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const blobOf = (...values: number[]): Blob => new Blob([new Uint8Array(values)]);

async function bytesOf(blob: Blob | null): Promise<number[] | null> {
  return blob ? Array.from(new Uint8Array(await blob.arrayBuffer())) : null;
}

async function expectBytes(blob: Blob | null, expected: number[] | null, message: string): Promise<void> {
  const actual = await bytesOf(blob);
  check(JSON.stringify(actual) === JSON.stringify(expected), `${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

async function putOk(store: BlobStore, projectId: string, key: string, blob: Blob): Promise<void> {
  const result = await store.put(projectId, key, blob);
  check(result.ok, `put ${projectId}/${key} failed: ${result.ok ? '' : result.error.message}`);
}

export const blobStoreContract: ContractCase[] = [
  {
    name: 'R1 a stored blob comes back with the same bytes',
    async run(store) {
      await putOk(store, 'project-a', 'model.glb', blobOf(1, 2, 3, 250, 0, 7));
      await expectBytes(await store.get('project-a', 'model.glb'), [1, 2, 3, 250, 0, 7], 'stored bytes');
    },
  },
  {
    name: 'R1 a blob never stored, or stored for another project, reads as null',
    async run(store) {
      await putOk(store, 'project-a', 'model.glb', blobOf(1));
      check((await store.get('project-a', 'other.glb')) === null, 'unknown key should be null');
      check((await store.get('project-b', 'model.glb')) === null, 'other project should be null');
    },
  },
  {
    name: 'R1 storing the same key again replaces the blob, including with a shorter one',
    async run(store) {
      await putOk(store, 'project-a', 'thumbnail.jpg', blobOf(1, 2, 3, 4, 5));
      await putOk(store, 'project-a', 'thumbnail.jpg', blobOf(9, 8));
      await expectBytes(await store.get('project-a', 'thumbnail.jpg'), [9, 8], 'replaced bytes');
    },
  },
  {
    name: 'R1 an empty blob and a four-megabyte blob both round-trip',
    async run(store) {
      await putOk(store, 'project-a', 'empty.bin', new Blob([]));
      await expectBytes(await store.get('project-a', 'empty.bin'), [], 'empty blob');
      const big = new Uint8Array(4 * 1024 * 1024);
      for (let i = 0; i < big.length; i += 4099) big[i] = (i / 4099) % 251;
      await putOk(store, 'project-a', 'textures/big.png', new Blob([big]));
      const back = await store.get('project-a', 'textures/big.png');
      check(back !== null && back.size === big.length, 'big blob size');
      const copy = new Uint8Array(await back.arrayBuffer());
      for (let i = 0; i < big.length; i += 4099) check(copy[i] === big[i], `big blob byte ${i}`);
    },
  },
  {
    name: 'R1 keys with folders work; list gives every key of the project sorted, or only those under a prefix',
    async run(store) {
      await putOk(store, 'project-a', 'sets/set-1/returned.png', blobOf(1));
      await putOk(store, 'project-a', 'model.glb', blobOf(2));
      await putOk(store, 'project-a', 'textures/Body-albedo.png', blobOf(3));
      await putOk(store, 'project-a', 'sets/set-2/bake.png', blobOf(4));
      await putOk(store, 'project-b', 'model.glb', blobOf(5));
      const all = await store.list('project-a');
      check(JSON.stringify(all) === JSON.stringify(['model.glb', 'sets/set-1/returned.png', 'sets/set-2/bake.png', 'textures/Body-albedo.png']), `list: ${JSON.stringify(all)}`);
      const sets = await store.list('project-a', 'sets/');
      check(JSON.stringify(sets) === JSON.stringify(['sets/set-1/returned.png', 'sets/set-2/bake.png']), `list prefix: ${JSON.stringify(sets)}`);
      check((await store.list('project-a', 'nothing/')).length === 0, 'prefix with no match');
    },
  },
  {
    name: 'R1 listing a project with nothing stored gives an empty list',
    async run(store) {
      check((await store.list('never-used')).length === 0, 'empty project');
    },
  },
  {
    name: 'R1 delete removes only that blob, and deleting a blob that is not there succeeds',
    async run(store) {
      await putOk(store, 'project-a', 'refs/ref-1.png', blobOf(1));
      await putOk(store, 'project-a', 'refs/ref-2.png', blobOf(2));
      check((await store.delete('project-a', 'refs/ref-1.png')).ok, 'delete existing');
      check((await store.get('project-a', 'refs/ref-1.png')) === null, 'deleted blob is gone');
      await expectBytes(await store.get('project-a', 'refs/ref-2.png'), [2], 'neighbour stays');
      check((await store.delete('project-a', 'refs/ref-1.png')).ok, 'delete missing');
      check((await store.delete('no-such-project', 'x.png')).ok, 'delete in missing project');
      const left = await store.list('project-a');
      check(JSON.stringify(left) === JSON.stringify(['refs/ref-2.png']), `after delete: ${JSON.stringify(left)}`);
    },
  },
  {
    name: 'R1 projects are separate: the same key in two projects, and deleting one project leaves the other whole',
    async run(store) {
      await putOk(store, 'project-a', 'model.glb', blobOf(1));
      await putOk(store, 'project-a', 'sets/s/bake.png', blobOf(2));
      await putOk(store, 'project-b', 'model.glb', blobOf(3));
      await expectBytes(await store.get('project-a', 'model.glb'), [1], 'project a');
      await expectBytes(await store.get('project-b', 'model.glb'), [3], 'project b');
      check((await store.deleteProject('project-a')).ok, 'deleteProject');
      check((await store.list('project-a')).length === 0, 'project a emptied');
      check((await store.get('project-a', 'sets/s/bake.png')) === null, 'nested blob of deleted project');
      await expectBytes(await store.get('project-b', 'model.glb'), [3], 'project b untouched');
      check((await store.deleteProject('project-a')).ok, 'deleting a missing project succeeds');
      await putOk(store, 'project-a', 'model.glb', blobOf(4));
      await expectBytes(await store.get('project-a', 'model.glb'), [4], 'project can be used again after deletion');
    },
  },
  {
    name: 'R1 keys and project ids that could leave the project folder are refused when writing and read as nothing',
    async run(store) {
      for (const key of ['../escape.bin', '/absolute.bin', 'a/../b.bin', 'a\\b.bin', '', 'a//b.bin']) {
        const put = await store.put('project-a', key, blobOf(1));
        check(!put.ok && put.error.code === 'corrupt', `put ${JSON.stringify(key)} should be refused`);
        const removed = await store.delete('project-a', key);
        check(!removed.ok && removed.error.code === 'corrupt', `delete ${JSON.stringify(key)} should be refused`);
        check((await store.get('project-a', key)) === null, `get ${JSON.stringify(key)} should be null`);
      }
      for (const projectId of ['', '..', 'a/b', '../other', '.']) {
        const put = await store.put(projectId, 'model.glb', blobOf(1));
        check(!put.ok && put.error.code === 'corrupt', `put in project ${JSON.stringify(projectId)} should be refused`);
        const removed = await store.deleteProject(projectId);
        check(!removed.ok && removed.error.code === 'corrupt', `deleteProject ${JSON.stringify(projectId)} should be refused`);
        check((await store.list(projectId)).length === 0, `list ${JSON.stringify(projectId)} should be empty`);
      }
      check((await store.list('project-a')).length === 0, 'nothing was written by the refused calls');
    },
  },
  {
    name: 'R1 writes to different keys at the same time all succeed, and two writes to one key leave one whole value',
    async run(store) {
      const results = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => store.put('project-a', `textures/t${n}.png`, blobOf(n, n, n))));
      check(results.every((result) => result.ok), 'parallel puts');
      const listed = await store.list('project-a', 'textures/');
      check(listed.length === 6, `six keys listed, got ${listed.length}`);
      await Promise.all([store.put('project-a', 'same.bin', blobOf(1, 1, 1, 1)), store.put('project-a', 'same.bin', blobOf(2, 2))]);
      const value = await bytesOf(await store.get('project-a', 'same.bin'));
      check(JSON.stringify(value) === '[1,1,1,1]' || JSON.stringify(value) === '[2,2]', `whole value expected, got ${JSON.stringify(value)}`);
    },
  },
];
