import { useEffect, useRef, useState } from 'react';
import { loadModel } from '../projection/engine';
import type { ProjectStore } from '../projects/ProjectStore';
import { useRevealOnTour } from '../tutorial';
import { Button, Icon } from '../ui-kit';
import { REVEAL_NEW_PROJECT } from './tutorial/revealIds';
import { loadModelAsset } from '../viewport/loadModelAsset';
import { importModelFlow } from './importModelFlow';
import { NewProjectDialog } from './NewProjectDialog';
import { readDeviceMaxTextureSize } from './readDeviceMaxTextureSize';
import { projectHash } from './router';
import type { TextureSize } from '../textureSize/textureSize';

interface NewProjectButtonProps {
  store: Pick<ProjectStore, 'createProject' | 'requestPersistence'>;
  importFlow?: typeof importModelFlow;
  large?: boolean; // the empty list's one big action
  readMaxTextureSize?: () => number;
}

// New project: a dialog asks for the name, Upload model opens the file browser, and once the model is read the dialog asks for the texture size.
// A failure is shown in the dialog and nothing is opened.
export function NewProjectButton({ store, importFlow = importModelFlow, large = false, readMaxTextureSize = readDeviceMaxTextureSize }: NewProjectButtonProps): React.JSX.Element {
  const answerSize = useRef<((size: TextureSize | null) => void) | null>(null);
  const [sizeStep, setSizeStep] = useState<{ maxTextureSize: number } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const typedName = useRef('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useRevealOnTour(REVEAL_NEW_PROJECT, { open: () => setOpen(true), close: () => setOpen(false) }); // the welcome's New project

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      answerSize.current?.(null); // a project still waiting for its size is not created
    };
  }, []);

  // Projects R18: the flow waits here until the dialog's second step answers.
  const chooseTextureSize = (): Promise<TextureSize | null> => {
    if (!mounted.current) return Promise.resolve(null);
    setBusy(false);
    setSizeStep({ maxTextureSize: readMaxTextureSize() });
    return new Promise((resolve) => {
      answerSize.current = (size) => {
        answerSize.current = null;
        if (mounted.current) {
          setSizeStep(null);
          setBusy(size !== null);
        }
        resolve(size);
      };
    });
  };

  const importPicked = async (file: File): Promise<void> => {
    setBusy(true);
    setError(null);
    const result = await importFlow(file, { store, loadModel, loadModelAsset, name: typedName.current, chooseTextureSize });
    if (!result.ok && result.error.code === 'cancelled') return; // the person closed the second step: nothing to say
    if (result.ok) void store.requestPersistence(); // asks the browser to keep this origin's storage; the answer changes nothing here
    if (!mounted.current) return; // the user went elsewhere meanwhile: the project is stored, but it must not take over the address
    setBusy(false);
    if (result.ok) {
      setOpen(false);
      window.location.hash = projectHash(result.value.id);
    } else {
      setError(result.error.message);
    }
  };

  return (
    <>
      <Button variant="primary" size={large ? 'large' : 'default'} tutorial="projects-new" icon={<Icon name="plus" size={26} />} title="New project" onClick={() => setOpen(true)}>
        New project
      </Button>
      {open && (
        <NewProjectDialog
          busy={busy}
          error={error}
          sizeStep={sizeStep === null ? null : { ...sizeStep, onCreate: (size) => answerSize.current?.(size) }}
          onCancel={() => {
            answerSize.current?.(null);
            setOpen(false);
            setError(null);
          }}
          onUploadModel={(name) => {
            typedName.current = name;
            input.current?.click();
          }}
        />
      )}
      <input
        ref={input}
        type="file"
        hidden
        accept=".glb,model/gltf-binary"
        data-testid="model-file-input"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void importPicked(file);
        }}
      />
    </>
  );
}
