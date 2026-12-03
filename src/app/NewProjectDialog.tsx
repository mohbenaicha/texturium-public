import { useState, type KeyboardEvent } from 'react';
import { TextureSizeSelect } from '../generation';
import { normalizeProjectName } from '../projects/records/projectRecords';
import { DEFAULT_TEXTURE_SIZE, type TextureSize } from '../textureSize/textureSize';
import { Button, Dialog, TextInput } from '../ui-kit';
import './NewProjectDialog.css';

interface NewProjectDialogProps {
  busy: boolean; // the chosen model is being read or stored: the dialog cannot be closed meanwhile
  error: string | null; // why the last chosen file made no project
  onUploadModel(name: string): void; // the name is valid and trimmed; the owner opens the file browser
  onCancel(): void;
  sizeStep?: { maxTextureSize: number; onCreate(size: TextureSize): void } | null; // set once the model has been read
}

const NAME_MESSAGE = 'Enter a name of 1 to 120 characters.';

/** A new project (projects R9, R18): the name, then, after the model is read, its texture size. A click outside closes neither step. */
export function NewProjectDialog({ busy, error, onUploadModel, onCancel, sizeStep = null }: NewProjectDialogProps): React.JSX.Element {
  const [value, setValue] = useState('');
  const [size, setSize] = useState<TextureSize>(DEFAULT_TEXTURE_SIZE);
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
      closeOnOutsideClick={false}
      actions={
        <>
          <Button variant="ghost" disabled={busy} onClick={onCancel}>Cancel</Button>
          {sizeStep === null ? (
            <Button variant="primary" loading={busy} disabled={name === null} onClick={uploadModel}>Upload model</Button>
          ) : (
            <Button variant="primary" onClick={() => sizeStep.onCreate(size)}>Create project</Button>
          )}
        </>
      }
    >
      {sizeStep === null ? (
        <div className="new-project-dialog" onKeyDown={uploadOnEnter}>
          <TextInput label="Project name" tip="What this project is called in the list." placeholder="Project name" value={value} onChange={setValue} disabled={busy} {...(nameError === undefined ? {} : { error: nameError })} />
          {busy && <p className="new-project-dialog__status" role="status">Reading the model</p>}
          {error !== null && !busy && <p className="new-project-dialog__error" role="alert">{error}</p>}
        </div>
      ) : (
        <div className="new-project-dialog">
          <TextureSizeSelect value={size} maxTextureSize={sizeStep.maxTextureSize} onChange={setSize} />
        </div>
      )}
    </Dialog>
  );
}
