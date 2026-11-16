import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// jsdom does no layout, so the look of the card grid (projection/mode R4, R36) is pinned where it is written: in the stylesheet, through tokens.
const src = (path: string): string => resolve(__dirname, '../../../../src', path);
const css = (path: string): string => readFileSync(src(path), 'utf8');

/** The declarations of the first rule whose selector list is exactly `selector`. */
function rule(sheet: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const found = new RegExp(`(?:^|\\}|\\*/)\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(sheet);
  if (found === null) throw new Error(`no rule for ${selector}`);
  return found[1]!;
}

const sheet = css('projection/mode/ui/ProjectionsTab.css');

describe('projection/mode R4 card grid look', () => {
  it('R4 the grid is always two equal columns with a token gap', () => {
    const grid = rule(sheet, '.projections-tab__grid');
    expect(grid).toMatch(/display:\s*grid/);
    expect(grid).toMatch(/grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
    expect(grid).toMatch(/gap:\s*var\(--space-2\)/);
  });

  it('R4 a card is a square with the control radius', () => {
    const card = rule(sheet, '.layer-card');
    expect(card).toMatch(/aspect-ratio:\s*1/);
    expect(card).toMatch(/border-radius:\s*var\(--radius-control\)/);
  });

  it('R4 an active card is shown by a plain gold outline set off the card, and by nothing else', () => {
    const active = rule(sheet, ".layer-card[aria-pressed='true']");
    expect(active).toMatch(/outline:\s*2px solid var\(--gold\)/);
    expect(active).toMatch(/outline-offset:\s*2px/);
    expect(active).not.toMatch(/background|box-shadow|filter|animation|transform/);
  });

  it('R36 the weight picture lies over the card picture and never catches the pointer', () => {
    const overlay = rule(sheet, '.layer-card__weights');
    expect(overlay).toMatch(/position:\s*absolute/);
    expect(overlay).toMatch(/inset:\s*0/);
    expect(overlay).toMatch(/pointer-events:\s*none/);
  });

  it('R4 only tokens: no colour literal in the stylesheet', () => {
    expect(sheet).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
  });

  it('R4 the old rows are gone: no row, weight bar or note style, and no LayerRow file', () => {
    expect(sheet).not.toMatch(/layer-row|projections-tab__rows|projections-tab__note/);
    expect(existsSync(src('projection/mode/ui/LayerRow.tsx'))).toBe(false);
  });
});
