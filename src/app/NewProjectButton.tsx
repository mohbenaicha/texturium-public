import { useEffect, useRef, useState } from 'react';
import { loadModel } from '../projection/engine';
import type { ProjectStore } from '../projects/ProjectStore';
import { Button } from '../ui-kit';
import { loadModelAsset } from '../viewport/loadModelAsset';
import { importModelFlow } from './importModelFlow';
import { projectHash } from './router';

export interface NewProjectButtonProps {
  store: Pick<ProjectStore, 'createProject' | 'requestPersistence'>;
  importFlow?: typeof importModelFlow;
}

// Picks a GLB, makes a project from it and opens it; a failure is shown here and nothing is opened.
export function NewProjectButton({ store, importFlow = importModelFlow }: NewProjectButtonProps): React.JSX.Element {
  const input = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const importPicked = async (file: File): Promise<void> => {
    setBusy(true);
    setError(null);
    const result = await importFlow(file, { store, loadModel, loadModelAsset });
    if (result.ok) void store.requestPersistence(); // asks the browser to keep this origin's storage; the answer changes nothing here
    if (!mounted.current) return; // the user went elsewhere meanwhile: the project is stored, but it must not take over the address
    setBusy(false);
    if (result.ok) window.location.hash = projectHash(result.value.id);
    else setError(result.error.message);
  };

  return (
    <div>
      <Button variant="primary" loading={busy} onClick={() => input.current?.click()}>
        New project
      </Button>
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
      {error !== null && <p role="alert">{error}</p>}
    </div>
  );
}
