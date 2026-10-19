import { createStore, useStore } from 'zustand';
import type { ShadingMode } from '../viewport';

export type LeftTab = 'textures' | 'uv' | 'projections';

export type UvOverlayChoice = 'none' | 'coverage';

export interface ShellState {
  leftTab: LeftTab;
  shadingMode: ShadingMode;
  textureOverlay: number | null; // the picture shown enlarged: its index in the shown model's texture list
  uvZoom: number; // percent
  uvOverlay: UvOverlayChoice;
  setLeftTab: (tab: LeftTab) => void;
  setShadingMode: (mode: ShadingMode) => void;
  openTexture: (index: number) => void;
  closeTexture: () => void;
  setUvZoom: (zoom: number) => void;
  setUvOverlay: (overlay: UvOverlayChoice) => void;
}

export const createShellStore = () =>
  createStore<ShellState>((set) => ({
    leftTab: 'textures',
    shadingMode: 'lit',
    textureOverlay: null,
    uvZoom: 100,
    uvOverlay: 'none',
    setUvZoom: (uvZoom) => set({ uvZoom }),
    setUvOverlay: (uvOverlay) => set({ uvOverlay }),
    setLeftTab: (leftTab) => set({ leftTab }),
    setShadingMode: (shadingMode) => set({ shadingMode }),
    openTexture: (textureOverlay) => set({ textureOverlay }),
    closeTexture: () => set({ textureOverlay: null }),
  }));

export const shellStore = createShellStore();

export const useShellStore = <T,>(select: (state: ShellState) => T): T => useStore(shellStore, select);
