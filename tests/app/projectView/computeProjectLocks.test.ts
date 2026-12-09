import { describe, expect, it } from 'vitest';
import { computeBlockReasons, computeShellLocks, type ProjectActivity } from '../../../src/app/projectView/computeProjectLocks';

const IDLE: ProjectActivity = { canWrite: true, taskRunning: false, setOpen: false, setBusy: false, storingEdits: false };
const WAIT = 'Wait for the current task to finish.';

describe('computeBlockReasons', () => {
  it('textures R16 R18 projects R13 nothing is off in an idle project this tab holds', () => {
    expect(computeBlockReasons(IDLE)).toEqual({ taskBlock: null, setOrTaskBlock: null, pictureLockReason: null, exportBlock: null });
  });

  it('projects R13 a running task blocks Settings, Export, the download and the pictures', () => {
    expect(computeBlockReasons({ ...IDLE, taskRunning: true })).toEqual({ taskBlock: WAIT, setOrTaskBlock: WAIT, pictureLockReason: WAIT, exportBlock: WAIT });
  });

  it('projects R13 an open set asks Export to exit the mode, before the running task, and leaves Settings to the task', () => {
    expect(computeBlockReasons({ ...IDLE, setOpen: true })).toEqual({ taskBlock: null, setOrTaskBlock: WAIT, pictureLockReason: WAIT, exportBlock: 'Exit projection mode to export.' });
    expect(computeBlockReasons({ ...IDLE, setOpen: true, taskRunning: true })).toMatchObject({ taskBlock: WAIT, exportBlock: 'Exit projection mode to export.' });
  });

  it.each(['setBusy', 'storingEdits'] as const)('textures R16 R18 %s blocks the download and the pictures, not Export or Settings', (field) => {
    expect(computeBlockReasons({ ...IDLE, [field]: true })).toEqual({ taskBlock: null, setOrTaskBlock: WAIT, pictureLockReason: WAIT, exportBlock: null });
  });

  it('textures R18 a project another tab holds gives that reason for the pictures before any other, and blocks nothing else', () => {
    expect(computeBlockReasons({ ...IDLE, canWrite: false })).toEqual({ taskBlock: null, setOrTaskBlock: null, pictureLockReason: 'This project is open in another tab.', exportBlock: null });
    expect(computeBlockReasons({ ...IDLE, canWrite: false, taskRunning: true }).pictureLockReason).toBe('This project is open in another tab.');
  });
});

describe('computeShellLocks', () => {
  it.each([
    [false, false, false, false, false],
    [true, false, false, true, false],
    [false, true, false, true, true],
    [false, false, true, true, true],
    [true, true, false, true, true],
    [true, false, true, true, true],
  ])('custom R30 mesh edit R2 R33 setup %s, mesh edit %s, storing %s: shell locked %s, right panel locked %s', (setupOpen, meshEditRunning, storingEdits, locked, rightLocked) => {
    expect(computeShellLocks({ setupOpen, meshEditRunning, storingEdits })).toEqual({ locked, rightLocked });
  });
});
