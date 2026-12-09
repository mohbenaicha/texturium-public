// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectionTutorial, TUTORIAL_SEEN_KEY } from '../../../src/app/tutorial/ProjectionTutorial';
import { REVEAL_NEW_PROJECT } from '../../../src/app/tutorial/revealIds';
import { TutorialButton, TutorialListButton } from '../../../src/app/tutorial/TutorialButtons';
import type { ProjectStore } from '../../../src/projects/ProjectStore';
import { useRevealOnTour } from '../../../src/tutorial';
import { parseTutorialText } from '../../../src/tutorial/tutorialText';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.location.hash = '';
});

const store = { listProjects: async () => ({ ok: true, value: [] }) } as unknown as ProjectStore;
const FIRST_HEADING = parseTutorialText(readFileSync('src/app/tutorial/tutorial-text.md', 'utf8'))['work.left']!.heading;
const WELCOME = 'Welcome to Texturium';

function NewProjectOwner({ onOpen }: { onOpen: () => void }): null {
  useRevealOnTour(REVEAL_NEW_PROJECT, { open: onOpen, close: () => undefined });
  return null;
}

const mount = ({ onList = true, children = null as React.ReactNode } = {}) =>
  render(
    <ProjectionTutorial store={store} onList={onList} importDemo={async () => ({ ok: false, error: { message: 'unused' } })} onDemoImported={vi.fn()} envKeysOffered={() => false}>
      {children}
    </ProjectionTutorial>,
  );

describe('app/tutorial the welcome and the Tutorial buttons (R1)', () => {
  it('TestR1_the_welcome_shows_on_the_first_visit_to_the_list_only_once', () => {
    mount();
    expect(screen.getByRole('dialog', { name: WELCOME })).toBeTruthy();
    expect(window.localStorage.getItem(TUTORIAL_SEEN_KEY)).not.toBeNull();
    cleanup();
    mount();
    expect(screen.queryByRole('dialog', { name: WELCOME })).toBeNull();
  });

  it('TestR1_the_welcome_waits_for_the_project_list', () => {
    mount({ onList: false });
    expect(screen.queryByRole('dialog', { name: WELCOME })).toBeNull();
    expect(window.localStorage.getItem(TUTORIAL_SEEN_KEY)).toBeNull();
  });

  it('TestR1_new_project_on_the_welcome_closes_it_and_opens_new_project', async () => {
    const onOpen = vi.fn();
    mount({ children: <NewProjectOwner onOpen={onOpen} /> });
    await userEvent.click(screen.getByRole('button', { name: 'New project' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: WELCOME })).toBeNull();
  });

  it('TestR1_the_list_button_starts_the_tour_at_its_first_step', async () => {
    window.localStorage.setItem(TUTORIAL_SEEN_KEY, '1');
    mount({ children: <TutorialListButton /> });
    await userEvent.click(screen.getByRole('button', { name: 'Tutorial' }));
    expect(await screen.findByText(FIRST_HEADING, undefined, { timeout: 5000 })).toBeTruthy();
  });

  it('TestR1_the_project_button_starts_the_tour_and_is_off_with_the_reason_while_the_project_cannot_be_left', async () => {
    window.localStorage.setItem(TUTORIAL_SEEN_KEY, '1');
    mount({ onList: false, children: <TutorialButton disabledReason="A run is going." /> });
    expect((screen.getByRole('button', { name: 'Tutorial' }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    mount({ onList: false, children: <TutorialButton disabledReason={null} /> });
    await userEvent.click(screen.getByRole('button', { name: 'Tutorial' }));
    expect(await screen.findByText(FIRST_HEADING, undefined, { timeout: 5000 })).toBeTruthy();
  });
});
