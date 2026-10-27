import { useShellStore, type ShellState } from './shellStore';

type ShellPanelState = Omit<ShellState, 'uvZoom' | 'setUvZoom' | 'uvOverlay' | 'setUvOverlay'>;

/** The shell store's panel state and setters, read together for one project view. The UV tab reads its own zoom and overlay (UvTabFromShell), so zooming does not re-render the view. */
export function useShellPanels(): ShellPanelState {
  const leftTab = useShellStore((state) => state.leftTab);
  const setLeftTab = useShellStore((state) => state.setLeftTab);
  const shadingMode = useShellStore((state) => state.shadingMode);
  const setShadingMode = useShellStore((state) => state.setShadingMode);
  return { leftTab, setLeftTab, shadingMode, setShadingMode };
}
