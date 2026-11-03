import { describe, expect, it, vi } from 'vitest';
import type { EditedModelJob } from '../../../src/meshEdit/apply/applyMeshEdits';
import { saveAppliedEdits, type SaveChoice } from '../../../src/meshEdit/apply/saveAppliedEdits';
import { createMeshEditSaveStore } from '../../../src/meshEdit/apply/saveState';
import type { ProjectRecord } from '../../../src/projects/records/projectRecords';

const startProject = { id: 'p1', modelBlobKey: 'model.glb', mesh: { vertexCount: 1, triangleCount: 1 } } as unknown as ProjectRecord;
const storedProject = { ...startProject, modelBlobKey: 'model-edit-e1.glb' } as ProjectRecord;

function fixture(options: { writeFailures?: number; exportFails?: boolean } = {}) {
  let writeFailures = options.writeFailures ?? 0;
  let counter = 0;
  const writeBlob = vi.fn(async () => (writeFailures-- > 0 ? { ok: false as const, error: { message: 'Disk is full.' } } : { ok: true as const, value: undefined }));
  const store = {
    writeBlob,
    deleteBlob: vi.fn(async () => ({ ok: true as const, value: undefined })),
    replaceProjectModel: vi.fn(async () => ({ ok: true as const, value: undefined })),
    loadProject: vi.fn(async () => ({ ok: true as const, value: storedProject })),
  };
  const exportScene = vi.fn(async () => (options.exportFails ? { ok: false as const, lostExtensions: [], error: { message: 'Export broke.' } } : { ok: true as const, value: new ArrayBuffer(4), lostExtensions: [] }));
  const job = { project: startProject, sourceBytes: new ArrayBuffer(1), edited: {}, counts: { vertexCount: 1, triangleCount: 1 }, exported: null, dispose: vi.fn() } as unknown as EditedModelJob;
  const state = createMeshEditSaveStore();
  const events: string[] = [];
  const answers: SaveChoice[] = [];
  const askChoice = vi.fn(async () => {
    events.push(`asked:${state.getState().phase}:${state.getState().message}`);
    return answers.shift() ?? 'abandon';
  });
  const onStored = vi.fn(async () => void events.push('stored'));
  const onDiscarded = vi.fn(async () => void events.push('discarded'));
  const run = () =>
    saveAppliedEdits({
      projectId: 'p1',
      deps: { store: store as never, exportScene: exportScene as never, newId: () => `e${++counter}` },
      job,
      state: state.getState(),
      askChoice,
      onStored,
      onDiscarded,
    });
  return { store, exportScene, job, state, events, answers, onStored, onDiscarded, run };
}

describe('saveAppliedEdits (mesh edit R33: storing the edits that are already shown)', () => {
  it('mesh edit R33 stores the file, hands the project over and frees the job', async () => {
    const f = fixture();
    f.state.getState().begin();
    expect(await f.run()).toBe(true);
    expect(f.onStored).toHaveBeenCalledWith(storedProject);
    expect(f.job.dispose).toHaveBeenCalled();
    expect(f.state.getState().phase).toBe('idle');
  });

  it('mesh edit R33 a failed write is shown with its reason and waits for the person; nothing is handed over meanwhile', async () => {
    const f = fixture({ writeFailures: 1 });
    f.answers.push('discard');
    await f.run();
    expect(f.events[0]).toBe('asked:failed:Disk is full.');
    expect(f.onStored).not.toHaveBeenCalled();
  });

  it('mesh edit R33 Retry stores the same edits without exporting again', async () => {
    const f = fixture({ writeFailures: 1 });
    f.answers.push('retry');
    expect(await f.run()).toBe(true);
    expect(f.exportScene).toHaveBeenCalledTimes(1);
    expect(f.store.writeBlob).toHaveBeenCalledTimes(2);
    expect(f.onStored).toHaveBeenCalledTimes(1);
    expect(f.state.getState().phase).toBe('idle');
  });

  it('mesh edit R33 a failed export is retried by exporting again', async () => {
    const f = fixture({ exportFails: true });
    f.answers.push('retry', 'discard');
    await f.run();
    expect(f.exportScene).toHaveBeenCalledTimes(2);
    expect(f.events[0]).toBe('asked:failed:Export broke.');
  });

  it('mesh edit R33 Discard edits shows the stored model again and frees the job', async () => {
    const f = fixture({ writeFailures: 5 });
    f.answers.push('discard');
    expect(await f.run()).toBe(false);
    expect(f.onDiscarded).toHaveBeenCalledTimes(1);
    expect(f.job.dispose).toHaveBeenCalled();
    expect(f.state.getState().phase).toBe('idle');
  });

  it('mesh edit R33 abandoning (the project was left) frees the job and shows nothing', async () => {
    const f = fixture({ writeFailures: 5 });
    f.answers.push('abandon');
    expect(await f.run()).toBe(false);
    expect(f.onDiscarded).not.toHaveBeenCalled();
    expect(f.job.dispose).toHaveBeenCalled();
  });
});
