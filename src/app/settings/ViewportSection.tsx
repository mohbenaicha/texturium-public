import type { ProjectStore } from '../../projects/ProjectStore';
import { Button } from '../../ui-kit';
import { DEFAULT_VIEWPORT_SETTINGS, HdriControls, LightControls, MeshControls, MetalControls, NormalControls, RoughnessControls, ShadingControls } from '../../viewport';
import { useViewportSettings } from '../useViewportSettings';
import { SettingsGroup } from './SettingsGroup';
import { SettingsPage } from './SettingsPage';

interface ViewportSectionProps {
  store: Pick<ProjectStore, 'loadAppSettings' | 'saveAppSettings'>;
  saveDelayMs?: number; // quiet time before a change is written (the gear popover's rule); tests shorten it
}

// Settings R8: the gear popover's controls on the saved app-wide viewport settings, as cards, with Reset to defaults. No viewport is live here;
// the settings apply when a project is next shown.
export function ViewportSection({ store, saveDelayMs }: ViewportSectionProps): React.JSX.Element {
  const { settings, loaded, change } = useViewportSettings(store, null, saveDelayMs === undefined ? {} : { saveDelayMs });
  const controls = { settings, onChange: change };
  return (
    <SettingsPage title="Viewport" description="These are the defaults every project starts with. They apply when you next open a project.">
      {loaded && (
        <>
          <SettingsGroup title="Light">
            <LightControls {...controls} />
          </SettingsGroup>
          <SettingsGroup title="HDRI">
            <HdriControls {...controls} />
          </SettingsGroup>
          <SettingsGroup title="Metal">
            <MetalControls {...controls} />
          </SettingsGroup>
          <SettingsGroup title="Roughness">
            <RoughnessControls {...controls} />
          </SettingsGroup>
          <SettingsGroup title="Normal">
            <NormalControls {...controls} />
          </SettingsGroup>
          <SettingsGroup title="Shading">
            <ShadingControls {...controls} />
          </SettingsGroup>
          <SettingsGroup title="Mesh">
            <MeshControls {...controls} />
          </SettingsGroup>
        </>
      )}
      <SettingsGroup
        title="Defaults"
        hint="Puts every viewport setting back to the value it starts with."
        actions={
          <Button disabled={!loaded} onClick={() => change(DEFAULT_VIEWPORT_SETTINGS)}>
            Reset to defaults
          </Button>
        }
      />
    </SettingsPage>
  );
}
