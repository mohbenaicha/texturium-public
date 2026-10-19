import { openBrowserProjectStore } from '../../src/projects/createBrowserProjectStore';
import { projectHash } from '../../src/app/router';
import { startApp } from '../../src/app/startApp';

// Seeds one project through the real store (once per browser profile), points the address at it unless the address is already set, then starts the real app.
async function seedAndStart(): Promise<void> {
  const opened = await openBrowserProjectStore();
  if (!opened.ok) throw new Error(opened.error.message);
  const store = opened.value;
  const existing = await store.listProjects();
  if (existing.ok && existing.value.length === 0) {
    const created = await store.createProject({
      name: 'Harness project',
      mesh: { id: 'mesh-1', name: 'cube', vertexCount: 8, triangleCount: 12, uvSource: 'file' },
      model: new Blob([new Uint8Array([1, 2, 3, 4])]),
      textures: [],
      generate: { prompt: '', referenceImages: [], channel: 'albedo', provider: 'gemini', modelId: 'gemini-3-pro-image', resolutionKey: '2K', quality: 'medium' },
    });
    if (!created.ok) throw new Error(created.error.message);
    window.location.hash = projectHash(created.value.id);
  }
  await startApp(document.getElementById('root')!);
  Object.assign(window, { appStarted: true });
}

void seedAndStart();
