import { useShellStore } from '../shellStore';
import { UvTab, type UvTabProps } from './UvTab';

type ShellUvTabProps = Omit<UvTabProps, 'zoom' | 'onZoomChange' | 'overlay' | 'onOverlayChange'>;

// The UV tab with its zoom and overlay kept in the shell store. Only this component follows them, so a wheel zoom re-renders the tab and not the project view around it.
export function UvTabFromShell(props: ShellUvTabProps): React.JSX.Element {
  const zoom = useShellStore((state) => state.uvZoom);
  const overlay = useShellStore((state) => state.uvOverlay);
  const setZoom = useShellStore((state) => state.setUvZoom);
  const setOverlay = useShellStore((state) => state.setUvOverlay);
  return <UvTab {...props} zoom={zoom} onZoomChange={setZoom} overlay={overlay} onOverlayChange={setOverlay} />;
}
