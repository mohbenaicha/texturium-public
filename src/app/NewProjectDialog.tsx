import { useState, type KeyboardEvent } from 'react';
import { normalizeProjectName } from '../projects/records/projectRecords';
import { Button, Dialog, TextInput } from '../ui-kit';
import './NewProjectDialog.css';

interface NewProjectDialogProps {
  busy: boolean; // the chosen model is being read: the dialog cannot be closed meanwhile
  error: string | null; // why the last chosen file made no project
  onUploadModel(name: string): void; // the name is valid and trimmed; the owner opens the file browser
  onCancel(): void;
}

const NAME_MESSAGE = 'Enter a name of 1 to 120 characters.';

/** Step one of a new project (projects R9): the name. "Upload model" is the step that follows. */
export function NewProjectDialog({ busy, error, onUploadModel, onCancel }: NewProjectDialogProps): React.JSX.Element {
  const [value, setValue] = useState('');
  const name = normalizeProjectName(value);
  const nameError = name === null && value.trim() !== '' ? NAME_MESSAGE : undefined;

  const uploadModel = (): void => {
    if (name !== null && !busy) onUploadModel(name);
  };
  const uploadOnEnter = (event: KeyboardEvent): void => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    uploadModel();
  };

  return (
    <Dialog
      open
      title="New project"
      onClose={onCancel}
      dismissible={!busy}
      actions={
        <>
          <Button variant="ghost" disabled={busy} onClick={onCancel}>Cancel</Button>
          <Button variant="primary" loading={busy} disabled={name === null} onClick={uploadModel}>Upload model</Button>
        </>
      }
    >
      <div className="new-project-dialog" onKeyDown={uploadOnEnter}>
        <TextInput label="Project name" tip="What this project is called in the list." placeholder="Project name" value={value} onChange={setValue} disabled={busy} {...(nameError === undefined ? {} : { error: nameError })} />
        {busy && <p className="new-project-dialog__status" role="status">Reading the model</p>}
        {error !== null && !busy && <p className="new-project-dialog__error" role="alert">{error}</p>}
      </div>
    </Dialog>
  );
}
