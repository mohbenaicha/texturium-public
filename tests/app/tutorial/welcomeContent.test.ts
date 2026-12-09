import { describe, expect, it } from 'vitest';
import { parseTutorialText } from '../../../src/tutorial/tutorialText';
import welcomeSource from '../../../src/app/tutorial/welcome-text.md?raw';
import { buildAgentSetupPrompt } from '../../../src/app/tutorial/agentSetupPrompt';
import { GITHUB_URL, WEB_APP_URL, WELCOME_LINKS } from '../../../src/app/tutorial/welcomeLinks';

const texts = parseTutorialText(welcomeSource);
const allWords = Object.values(texts).flatMap((text) => [text.heading, ...text.paragraphs]).join('\n');

describe('app/tutorial welcome words (R1)', () => {
  it('TestR1_the_words_file_has_the_welcome_parts_in_order', () => {
    expect(Object.keys(texts)).toEqual(['title', 'what', 'needs', 'where', 'privacy']);
    expect(texts.title?.heading).toBe('Welcome to Texturium');
    for (const id of ['what', 'needs', 'where', 'privacy']) expect(texts[id]?.paragraphs.length, id).toBeGreaterThan(0);
  });

  it('TestR1_what_it_does_says_it_generates_pbr_materials_by_image_projection', () => {
    expect(texts.what?.paragraphs.join(' ')).toContain('Generates PBR materials for your 3D models using image projection');
  });

  it('TestR1_the_words_name_the_model_file_both_providers_and_the_web_address', () => {
    expect(allWords).toContain('GLB');
    expect(allWords).toContain('Gemini');
    expect(allWords).toContain('OpenAI');
    expect(allWords).toContain('www.texturium.com');
  });

  it('TestR1_the_words_never_say_paint', () => {
    expect(allWords).not.toMatch(/paint/i);
  });

  it('TestR1_the_links_are_the_real_web_app_and_the_public_repository', () => {
    expect(WEB_APP_URL).toBe('https://www.texturium.com');
    expect(GITHUB_URL).toBe('https://github.com/mohbenaicha/texturium-public');
    expect(WELCOME_LINKS).toEqual({ web: WEB_APP_URL, github: GITHUB_URL });
  });
});

describe('app/tutorial agent setup prompt (R1)', () => {
  const prompt = buildAgentSetupPrompt(GITHUB_URL);

  it('TestR1_the_prompt_names_the_repository_and_sends_the_key_to_settings', () => {
    expect(prompt).toContain(GITHUB_URL);
    expect(prompt.toLowerCase()).toContain('clone');
    expect(prompt).toContain('Gemini');
    expect(prompt).toContain('OpenAI');
    expect(prompt).toContain('Settings');
  });

  it('TestR1_the_prompt_holds_no_key_shaped_text', () => {
    expect(prompt).not.toMatch(/sk-[A-Za-z0-9]/);
    expect(prompt).not.toMatch(/AIza[A-Za-z0-9_-]{10}/);
  });
});
