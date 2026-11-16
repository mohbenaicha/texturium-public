import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// jsdom does no layout, so the look of the badges (projection/mode R18) is pinned where it is written: in the stylesheets, through tokens.
const src = (path: string): string => resolve(__dirname, '../../../../src', path);
const css = (path: string): string => readFileSync(src(path), 'utf8');

/** The declarations of the first rule whose selector list is exactly `selector`. */
function rule(sheet: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const found = new RegExp(`(?:^|\\}|\\*/)\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(sheet);
  if (found === null) throw new Error(`no rule for ${selector}`);
  return found[1]!;
}

const badges = css('projection/mode/ui/LayerBadges.css');

describe('projection/mode R18 badge look', () => {
  it('R18 a near badge gets a gold outline set 2 px off the badge, so a gap separates it from the fill', () => {
    const near = rule(badges, ".layer-badges__badge[data-near='true']");
    expect(near).toMatch(/outline:\s*2px solid var\(--gold\)/);
    expect(near).toMatch(/outline-offset:\s*2px/);
  });

  it('R18 the gold is a token, and the active fill is unchanged and separate from the outline', () => {
    expect(css('ui-kit/tokens.css')).toMatch(/--gold:\s*#[0-9a-f]{6}/i);
    expect(rule(badges, ".layer-badges__badge[aria-pressed='true']")).toMatch(/background:\s*var\(--accent\)/);
    expect(rule(badges, ".layer-badges__badge[aria-pressed='true']")).not.toMatch(/outline/);
    expect(badges).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
  });

  it('R18 there is no second strip of chips: the accent overlay and its files are gone', () => {
    for (const file of ['ui/AccentOverlay.tsx', 'ui/AccentOverlay.css', 'input/computeAccents.ts', 'input/createLayerClickGate.ts', 'ui/useLayerClickGate.ts']) {
      expect(existsSync(src(`projection/mode/${file}`))).toBe(false);
    }
  });
});
