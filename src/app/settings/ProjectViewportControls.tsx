import { SettingsGroup, type ViewportControlProps } from '../../shell';
import { HdriControls, LightControls, MeshControls, MetalControls, NormalControls, RoughnessControls, ShadingControls } from '../../viewport';

// Settings R8: the gear popover's control cards of the projection app.
export function ProjectViewportControls(controls: ViewportControlProps): React.JSX.Element {
  return (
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
  );
}
