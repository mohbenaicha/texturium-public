// What is off, and why, while something else owns the project: the one place for the open project's lock rules.

const TASK_RUNNING = 'Wait for the current task to finish.';
const OPEN_ELSEWHERE = 'This project is open in another tab.';
const SET_OPEN = 'Exit projection mode to export.';

export interface ProjectActivity {
  canWrite: boolean; // this tab holds the project's lock
  taskRunning: boolean; // Generate or Generate UV is running
  setOpen: boolean; // a projection set is open
  setBusy: boolean; // a set is being entered or left
  storingEdits: boolean; // mesh edit R33: the applied edits are being stored, or storing failed
}

export interface BlockReasons {
  taskBlock: string | null; // keeps Settings off and refuses an address change: leaving would cancel the run, and an unwrap replaces the model mid-export
  setOrTaskBlock: string | null; // keeps Download model and Edit mesh off (textures R16)
  pictureLockReason: string | null; // textures R18
  exportBlock: string | null; // projects R13
}

export function computeBlockReasons({ canWrite, taskRunning, setOpen, setBusy, storingEdits }: ProjectActivity): BlockReasons {
  const taskBlock = taskRunning ? TASK_RUNNING : null;
  const setOrTaskBlock = setOpen || setBusy || taskRunning || storingEdits ? TASK_RUNNING : null;
  return {
    taskBlock,
    setOrTaskBlock,
    pictureLockReason: !canWrite ? OPEN_ELSEWHERE : setOrTaskBlock,
    exportBlock: setOpen ? SET_OPEN : taskBlock,
  };
}

export interface EditorActivity {
  setupOpen: boolean; // the custom generation setup overlay
  meshEditRunning: boolean;
  storingEdits: boolean;
}

/** Which parts of the shell are inert. Apart from computeBlockReasons: the mesh edit needs those before it knows whether it runs. */
export function computeShellLocks({ setupOpen, meshEditRunning, storingEdits }: EditorActivity): { locked: boolean; rightLocked: boolean } {
  return {
    locked: setupOpen || meshEditRunning || storingEdits,
    rightLocked: meshEditRunning || storingEdits, // the setup overlay leaves the right panel to lock itself (custom R30)
  };
}
