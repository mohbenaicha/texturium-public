import { createStore, useStore } from 'zustand';
import type { ShadingMode } from '../viewport';

export type LeftTab = 'textures' | 'uv' | 'projections';

export type UvOverlayChoice = 'none' | 'coverage';

export interface ShellState {
  leftTab: LeftTab;
  shadingMode: ShadingMode;
  uvZoom: number; // percent
  uvOverlay: UvOverlayChoice;
  setLeftTab: (tab: LeftTab) => void;
  setShadingMode: (mode: ShadingMode) => void;
  setUvZoom: (zoom: number) => void;
  setUvOverlay: (overlay: UvOverlayChoice) => void;
}

export const createShellStore = () =>
  createStore<ShellState>((set) => ({
    leftTab: 'textures',
    shadingMode: 'lit',
    uvZoom: 100,
    uvOverlay: 'none',
    setUvZoom: (uvZoom) => set({ uvZoom }),
    setUvOverlay: (uvOverlay) => set({ uvOverlay }),
    setLeftTab: (leftTab) => set({ leftTab }),
    setShadingMode: (shadingMode) => set({ shadingMode }),
  }));

export const shellStore = createShellStore();

export const useShellStore = <T,>(select: (state: ShellState) => T): T => useStore(shellStore, select);
