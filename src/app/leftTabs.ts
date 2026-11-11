import type { TabOption } from '../ui-kit';
import type { LeftTab } from './shellStore';

/** The three tabs of the left panel, in order (viewport-layout R5). */
export const LEFT_TAB_OPTIONS: TabOption<LeftTab>[] = [
  { value: 'textures', label: 'Materials' },
  { value: 'uv', label: 'UV' },
  { value: 'projections', label: 'Projections' },
];
