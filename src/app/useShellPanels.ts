import { useShellStore, type ShellState } from './shellStore';

/** The shell store's panel state and setters, read together for one project view. */
export function useShellPanels(): ShellState {
  const leftTab = useShellStore((state) => state.leftTab);
  const setLeftTab = useShellStore((state) => state.setLeftTab);
  const shadingMode = useShellStore((state) => state.shadingMode);
  const setShadingMode = useShellStore((state) => state.setShadingMode);
  const textureOverlay = useShellStore((state) => state.textureOverlay);
  const openTexture = useShellStore((state) => state.openTexture);
  const closeTexture = useShellStore((state) => state.closeTexture);
  const uvZoom = useShellStore((state) => state.uvZoom);
  const setUvZoom = useShellStore((state) => state.setUvZoom);
  const uvOverlay = useShellStore((state) => state.uvOverlay);
  const setUvOverlay = useShellStore((state) => state.setUvOverlay);
  return { leftTab, setLeftTab, shadingMode, setShadingMode, textureOverlay, openTexture, closeTexture, uvZoom, setUvZoom, uvOverlay, setUvOverlay };
}
