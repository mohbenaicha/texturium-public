import { useState } from 'react';
import type { ProjectStore } from '../../projects/ProjectStore';
import { describeStorageShortage, formatBytes } from '../../projects/storage/storageText';
import { ImportProjectButton, type ProjectImportState } from '../../projects/ui/ImportProjectButton';
import { Button } from '../../ui-kit';
import { useStorageWarning } from '../useStorageWarning';

export interface StorageSectionProps {
  store: Pick<ProjectStore, 'estimateStorage' | 'requestPersistence'>;
  projectImport: ProjectImportState; // the app's single import, shared with the project list
}

const KEPT = "Your browser will keep this site's data.";
const NOT_KEPT = 'The browser did not agree (or does not support it). Export your projects to keep copies.';

// Settings R10 and R11: browser storage usage, asking the browser to keep the data, and the shared Import control.
export function StorageSection({ store, projectImport }: StorageSectionProps): React.JSX.Element {
  const storage = useStorageWarning(store);
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);

  const keepData = async (): Promise<void> => {
    setAsking(true);
    const agreed = await store.requestPersistence();
    setAnswer(agreed ? KEPT : NOT_KEPT);
    setAsking(false);
  };

  const { estimate } = storage;
  return (
    <section aria-labelledby="storage-section-title">
      <h2 className="settings-view__heading" id="storage-section-title">
        Storage
      </h2>
      <p>{estimate === null ? 'Usage unknown' : `${formatBytes(estimate.usedBytes)} of ${formatBytes(estimate.quotaBytes)} used`}</p>
      {storage.warn && <p role="status">{describeStorageShortage(estimate, storage.full)}</p>}
      <div className="settings-row">
        <Button loading={asking} onClick={() => void keepData()}>
          Keep my data
        </Button>
        {answer !== null && <p role="status">{answer}</p>}
      </div>
      <p className="settings-note">
        Browsers may delete site data when space runs low. Use Export project in the top bar of an open project to make a copy of it.
      </p>
      <ImportProjectButton state={projectImport} />
      <p className="settings-note">Imported projects appear in the project list.</p>
    </section>
  );
}
