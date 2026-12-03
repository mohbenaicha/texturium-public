import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTutorialText } from '../../../src/tutorial/tutorialText';
import { TUTORIAL_SECTIONS } from '../../../src/app/tutorial/tutorialSteps';
import { REVEAL_SETUP_PLACEMENT } from '../../../src/app/tutorial/revealIds';

const read = (path: string): string => readFileSync(path, 'utf8');
const WORDS = parseTutorialText(read('src/app/tutorial/tutorial-text.md'));
const STEPS = TUTORIAL_SECTIONS.flatMap((section) => section.steps);
const SOURCE = readdirSync('src', { recursive: true })
  .map(String)
  .filter((path) => path.endsWith('.tsx') && !path.startsWith('tutorial') && !path.startsWith('materialgen'))
  .map((path) => read(`src/${path}`))
  .join('\n');

describe('app/tutorial words and anchors (R5)', () => {
  it('TestR5_every_step_has_words_and_every_entry_has_a_step', () => {
    expect(Object.keys(WORDS).sort()).toEqual(STEPS.map((step) => step.id).sort());
  });

  it('TestR5_the_words_never_say_paint', () => {
    expect(read('src/app/tutorial/tutorial-text.md')).not.toMatch(/paint/i);
    expect(read('src/app/tutorial/welcome-text.md')).not.toMatch(/paint/i);
  });

  it('TestR5_only_the_brush_and_layer_step_says_layer', () => {
    const saying = Object.entries(WORDS).filter(([, text]) => /\blayers?\b/i.test(JSON.stringify(text))).map(([id]) => id);
    expect(saying).toEqual(['brush.mode']);
  });

  it('TestR5_the_brush_step_names_each_mouse_direction', () => {
    const words = JSON.stringify(WORDS['brush.drags']);
    expect(words).toMatch(/Shift[^"]*left or right[^"]*size/i);
    expect(words).toMatch(/Alt[^"]*left or right[^"]*softness/i);
    expect(words).toMatch(/Alt[^"]*up or down[^"]*strength/i);
  });

  it('TestR9_placement_is_opened_for_its_steps_only', () => {
    const placing = STEPS.filter((step) => step.reveal?.includes(REVEAL_SETUP_PLACEMENT)).map((step) => step.id);
    expect(placing).toEqual(['setup.view', 'setup.take', 'setup.keep']);
    expect(STEPS.map((step) => step.id).indexOf('setup.assign')).toBe(STEPS.map((step) => step.id).indexOf('setup.keep') + 1);
  });

  it.each([...new Set(STEPS.map((step) => step.anchor))])('TestR5_anchor_%s_is_set_by_a_component', (anchor) => {
    expect(SOURCE).toMatch(new RegExp(`(tutorial|anchor)[=:] ?(\{[^}]*)?["']${anchor}["']`));
  });
});
