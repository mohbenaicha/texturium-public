import { importModelFlow } from '../../src/app/importModelFlow';
import { projectHash } from '../../src/app/router';
import { startApp } from '../../src/app/startApp';
import { loadModel } from '../../src/projection/engine';
import { openBrowserProjectStore } from '../../src/projects/createBrowserProjectStore';
import { loadModelAsset } from '../../src/viewport/loadModelAsset';
import { buildGlb } from '../support/buildGlb';

// Seeds one project (a quad, made by the real import flow and store) once per browser profile, points the address at it unless the address is already set, then starts the real app.
async function seedAndStart(): Promise<void> {
  const opened = await openBrowserProjectStore();
  if (!opened.ok) throw new Error(opened.error.message);
  const store = opened.value;
  const existing = await store.listProjects();
  if (existing.ok && existing.value.length === 0) {
    const quad = { name: 'Quad', positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], indices: [0, 1, 2, 0, 2, 3], uvs: [0, 0, 1, 0, 1, 1, 0, 1] };
    const created = await importModelFlow({ name: 'Harness project.glb', arrayBuffer: async () => buildGlb([quad]) }, { store, loadModel, loadModelAsset });
    if (!created.ok) throw new Error(created.error.message);
    window.location.hash = projectHash(created.value.id);
  }
  await startApp(document.getElementById('root')!);
  Object.assign(window, { appStarted: true });
}

void seedAndStart();
