import { createStore, useStore } from 'zustand';
import type { ShadingMode } from '../viewport';

export type LeftTab = 'textures' | 'uv' | 'projections';

export interface ShellState {
  leftTab: LeftTab;
  shadingMode: ShadingMode;
  setLeftTab: (tab: LeftTab) => void;
  setShadingMode: (mode: ShadingMode) => void;
}

export const createShellStore = () =>
  createStore<ShellState>((set) => ({
    leftTab: 'textures',
    shadingMode: 'lit',
    setLeftTab: (leftTab) => set({ leftTab }),
    setShadingMode: (shadingMode) => set({ shadingMode }),
  }));

export const shellStore = createShellStore();

export const useShellStore = <T,>(select: (state: ShellState) => T): T => useStore(shellStore, select);
