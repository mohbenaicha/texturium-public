import { useState } from 'react';
import type { CustomPlanRecord, SheetSettings } from '../../custom/planTypes';

export type SetupTab = 'simple' | 'custom';
/** app/tutorial R4: what the tour asks the setup overlay to open: its Custom tab. */
export const REVEAL_SETUP_CUSTOM = 'setup-custom';
/** app/tutorial R9: and camera placement, which it always leaves by Cancel. */
export const REVEAL_SETUP_PLACEMENT = 'setup-placement';

interface DraftsSnapshot {
  tab: SetupTab; // the visible one
  simple: CustomPlanRecord;
  custom: CustomPlanRecord; // may hold no camera, and then looks like a Simple plan: the tab, not the content, says what it is
}

const findPlanTab = (plan: CustomPlanRecord): SetupTab => (plan.userCameras === undefined ? 'simple' : 'custom');

// custom-cameras R14: each tab's first draft is the active plan when it is of that tab's kind.
function buildFirstDrafts(activePlan: CustomPlanRecord | null, presetPlan: CustomPlanRecord, defaults: SheetSettings): DraftsSnapshot {
  const drafts: DraftsSnapshot = { tab: 'simple', simple: presetPlan, custom: { sheets: [{ cameras: [], settings: defaults }], aux: presetPlan.aux } };
  if (activePlan === null) return drafts;
  const tab = findPlanTab(activePlan);
  return { ...drafts, tab, [tab]: activePlan };
}

/** custom-cameras R14, R15: the setup overlay's two drafts and which one is visible. The plans given are read on the first render only. */
export function useSetupDrafts(activePlan: CustomPlanRecord | null, presetPlan: CustomPlanRecord, defaults: SheetSettings) {
  const [drafts, setDrafts] = useState(() => buildFirstDrafts(activePlan, presetPlan, defaults));
  return {
    tab: drafts.tab,
    plan: drafts[drafts.tab],
    showTab: (tab: SetupTab): void => setDrafts((current) => ({ ...current, tab })),
    editPlan: (edit: (plan: CustomPlanRecord) => CustomPlanRecord): void => setDrafts((current) => ({ ...current, [current.tab]: edit(current[current.tab]) })),
    openPlan: (plan: CustomPlanRecord): void => setDrafts((current) => ({ ...current, tab: findPlanTab(plan), [findPlanTab(plan)]: plan })),
  };
}
