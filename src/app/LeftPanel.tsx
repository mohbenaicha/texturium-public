import type { ReactNode } from 'react';
import { Tabs, type TabOption } from '../ui-kit';
import type { LeftTab } from './shellStore';
import './LeftPanel.css';

const TAB_OPTIONS: TabOption<LeftTab>[] = [
  { value: 'textures', label: 'Textures' },
  { value: 'uv', label: 'UV' },
  { value: 'projections', label: 'Projections' },
];

export interface LeftPanelProps {
  tab: LeftTab;
  onTabChange: (tab: LeftTab) => void;
  content: Record<LeftTab, ReactNode>; // only the chosen tab's content is drawn
}

// The three tabs of R5 and the body of the chosen one.
export function LeftPanel({ tab, onTabChange, content }: LeftPanelProps): React.JSX.Element {
  return (
    <aside className="left-panel" data-testid="left-panel">
      <div className="left-panel__tabs">
        <Tabs label="Left panel" tabs={TAB_OPTIONS} value={tab} onChange={onTabChange} />
      </div>
      <div className="left-panel__body" role="tabpanel">
        {content[tab]}
      </div>
    </aside>
  );
}
