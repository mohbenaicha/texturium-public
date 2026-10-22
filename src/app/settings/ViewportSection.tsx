import type { ProjectStore } from '../../projects/ProjectStore';
import { Button } from '../../ui-kit';
import { DEFAULT_VIEWPORT_SETTINGS, ViewportSettingsPanel } from '../../viewport';
import { useViewportSettings } from '../useViewportSettings';

export interface ViewportSectionProps {
  store: Pick<ProjectStore, 'loadAppSettings' | 'saveAppSettings'>;
  saveDelayMs?: number; // quiet time before a change is written (the gear popover's rule); tests shorten it
}

// Settings R8: the gear popover's controls on the saved app-wide viewport settings, with Reset to defaults. No viewport is live here;
// the settings apply when a project is next shown.
export function ViewportSection({ store, saveDelayMs }: ViewportSectionProps): React.JSX.Element {
  const { settings, loaded, change } = useViewportSettings(store, null, saveDelayMs === undefined ? {} : { saveDelayMs });
  return (
    <section aria-labelledby="viewport-section-title">
      <h2 className="settings-view__heading" id="viewport-section-title">
        Viewport
      </h2>
      <p className="settings-note">These are the defaults every project starts with. They apply when you next open a project.</p>
      {loaded && <ViewportSettingsPanel settings={settings} onChange={change} />}
      <Button disabled={!loaded} onClick={() => change(DEFAULT_VIEWPORT_SETTINGS)}>
        Reset to defaults
      </Button>
    </section>
  );
}
