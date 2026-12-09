import { describe, expect, it, vi } from 'vitest';
import { projectHash, settingsHash, listHash } from '../../../src/app/router';
import { createProjectionTourStage, REVEAL_BUDGET_MS } from '../../../src/app/tutorial/projectionTourStage';

const setup = (demoId: string | null = 'demo-1') => {
  let hash = '#/somewhere';
  const goTo = vi.fn((next: string) => {
    hash = next;
  });
  const stage = createProjectionTourStage({ findDemoId: async () => demoId, forgetOpenProject: vi.fn(async () => undefined), currentHash: () => hash, goTo, openReveal: () => true, closeReveal: () => undefined });
  const enter = (name: string) => stage.enter({ id: 'step', anchor: 'anchor', stage: name }, new AbortController().signal);
  return { enter, goTo };
};

describe('app/tutorial the views the tour goes to', () => {
  it('TestR2_project_steps_go_to_the_demo_project_by_its_id', async () => {
    const { enter, goTo } = setup();
    await enter('project');
    expect(goTo).toHaveBeenCalledWith(projectHash('demo-1'));
  });

  it('TestR2_with_the_demo_gone_a_project_step_stays_where_it_is', async () => {
    const { enter, goTo } = setup(null);
    await enter('project');
    expect(goTo).not.toHaveBeenCalled();
  });

  it('TestR4_list_and_settings_steps_go_to_their_views_and_an_unknown_section_nowhere', async () => {
    const { enter, goTo } = setup();
    await enter('list');
    await enter('settings:models');
    await enter('settings:nothing');
    expect(goTo.mock.calls).toEqual([[listHash()], [settingsHash('models')]]);
  });

  it('TestR6_a_step_may_wait_twenty_seconds_for_what_it_opens', () => {
    expect(REVEAL_BUDGET_MS).toBe(20_000);
  });
});
