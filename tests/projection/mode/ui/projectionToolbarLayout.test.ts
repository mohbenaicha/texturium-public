import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// jsdom does no layout, so the toolbar's look (projection/mode R6) is pinned where it is written: in the stylesheets, through tokens.
const css = (path: string): string => readFileSync(resolve(__dirname, '../../../../src', path), 'utf8');

/** The declarations of the first rule whose selector list is exactly `selector`. */
function rule(sheet: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const found = new RegExp(`(?:^|\\}|\\*/)\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(sheet);
  if (found === null) throw new Error(`no rule for ${selector}`);
  return found[1]!;
}

const toolbarCss = css('projection/mode/ui/ProjectionToolbar.css');
const toolbar = rule(toolbarCss, '.projection-toolbar');

describe('projection/mode R6 toolbar layout', () => {
  it('R6 the toolbar is a column at the bottom right of the free part, against the right panel, not centred', () => {
    expect(toolbar).toMatch(/flex-direction:\s*column/);
    expect(toolbar).toMatch(/right:\s*calc\(var\(--stage-right,\s*0px\)\s*\+\s*var\(--space-4\)\)/);
    expect(toolbar).toMatch(/bottom:\s*calc\(var\(--stage-bottom,\s*0px\)\s*\+/);
    expect(toolbar).not.toMatch(/(?:^|[\s;])left:/);
    expect(toolbar).not.toMatch(/transform:/);
  });

  it('R6 it has a fixed width from one token and scrolls inside itself when the window is short', () => {
    expect(toolbar).toMatch(/--toolbar-width:\s*272px/);
    expect(toolbar).toMatch(/width:\s*var\(--toolbar-width\)/);
    expect(toolbar).toMatch(/max-height:\s*calc\([^;]*--stage-top/);
    expect(toolbar).toMatch(/overflow-y:\s*auto/);
  });

  it('R6 it has the shell radius of the floating panels, and the colours and spacing come from tokens', () => {
    expect(toolbar).toMatch(/border-radius:\s*var\(--shell-radius,\s*8px\)/);
    expect(toolbar).toMatch(/background:\s*var\(--bg-panel\)/);
    expect(toolbar).toMatch(/padding:\s*var\(--space-3\)/);
    expect(toolbarCss).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
  });

  it('R6 the controls are compact: a toolbar token of 28 px replaces the panels\' control height inside it', () => {
    expect(toolbar).toMatch(/--toolbar-control-height:\s*28px/);
    expect(toolbar).toMatch(/--control-height:\s*var\(--toolbar-control-height\)/);
  });

  it('R6 the two segmented toggles fill the row and keep the ui-kit radii (control and group), as the buttons do', () => {
    expect(rule(toolbarCss, '.projection-toolbar .ui-segmented')).toMatch(/display:\s*flex/);
    expect(toolbarCss).not.toMatch(/border-radius:\s*var\(--radius-pill\)/);
    expect(toolbarCss).not.toMatch(/\.ui-segmented[^{]*\{[^}]*border-radius/); // no radius override on the toggles
    expect(css('ui-kit/tokens.css')).not.toMatch(/--radius-pill/);
    expect(rule(css('ui-kit/SegmentedControl.css'), '.ui-segmented__option')).toMatch(/border-radius:\s*var\(--radius-control\)/);
    expect(rule(css('ui-kit/Button.css'), '.ui-button')).toMatch(/border-radius:\s*var\(--radius-control\)/);
  });

  it('R6 the sliders are rows of label, slider and value at the toolbar\'s width, and Reset / Exit / Bake share one row at equal width', () => {
    expect(toolbarCss).not.toMatch(/(?<![0-9])72px/); // the old compact track is gone
    expect(rule(toolbarCss, '.projection-toolbar__sliders')).toMatch(/flex-direction:\s*column/);
    expect(rule(toolbarCss, '.projection-toolbar__actions')).toMatch(/display:\s*grid/);
    expect(rule(toolbarCss, '.projection-toolbar__actions')).toMatch(/grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
  });
});

describe('generation/generate R42 and app/textures R23 spacing', () => {
  it('R42 the Generate panel\'s tab page spaces its fields by --space-2', () => {
    expect(rule(css('generation/ui/GeneratePanel.css'), '.generate-panel__page')).toMatch(/gap:\s*var\(--space-2\)/);
  });

  it('R23 the Textures tab\'s column spaces its sections by --space-2, and its grid keeps --space-1', () => {
    expect(rule(css('app/textures/TexturesTab.css'), '.textures-tab')).toMatch(/gap:\s*var\(--space-2\)/);
    expect(rule(css('app/textures/TexturesTab.css'), '.textures-tab__grid')).toMatch(/gap:\s*var\(--space-1\)/);
  });
});
