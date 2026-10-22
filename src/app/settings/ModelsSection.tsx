import type { discoverModels } from '../../generation';
import type { KeyVault } from '../../keys';
import type { ProjectStore } from '../../projects/ProjectStore';
import { Button, Select } from '../../ui-kit';
import { useModelListRefresh } from './useModelListRefresh';
import { useModelSettings } from './useModelSettings';

export interface ModelsSectionProps {
  store: Pick<ProjectStore, 'loadAppSettings' | 'saveAppSettings'>;
  vault: Pick<KeyVault, 'hasKey' | 'on' | 'ensureUnlocked' | 'getKey'>;
  keysLoaded: boolean; // the stored vault has been read, so hasKey can be trusted
  discover: typeof discoverModels;
}

const NO_KEY_TEXT = 'Add a key under API keys first.';

// Settings R5, R6: the prompt-enhancer dropdown and the model-list Refresh.
export function ModelsSection({ store, vault, keysLoaded, discover }: ModelsSectionProps): React.JSX.Element {
  const models = useModelSettings(store, vault, keysLoaded);
  const refresh = useModelListRefresh(store, vault, discover, models.adoptCatalog);
  const noKey = models.keyed.length === 0;

  return (
    <section aria-labelledby="models-section-title">
      <h2 className="settings-view__heading" id="models-section-title">
        Models
      </h2>
      {!models.loaded ? (
        <p role="status">Loading…</p>
      ) : (
        <>
          <Select label="Prompt enhancer model" options={models.options} value={models.value} disabled={noKey} onChange={(value) => void models.choose(value)} {...(models.saveError === null ? {} : { error: models.saveError })} />
          {noKey && <p className="settings-note">{NO_KEY_TEXT}</p>}
          <div className="settings-row">
            <Button loading={refresh.refreshing} disabled={noKey} onClick={() => void refresh.start()}>
              Refresh
            </Button>
            <span className="settings-note">{models.updatedAt === null ? 'Showing the built-in list' : `Updated ${new Date(models.updatedAt).toLocaleString()}`}</span>
          </div>
          {refresh.problems.length > 0 && (
            <ul className="settings-problems">
              {refresh.problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          )}
          {refresh.error !== null && <p role="alert">{refresh.error}</p>}
        </>
      )}
    </section>
  );
}
