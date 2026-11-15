import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// jsdom does no layout, so the floating layout (viewport-layout R37) is pinned where it is written: in the stylesheets. The real boxes are measured in the browser spec.
const css = (path: string): string => readFileSync(resolve(__dirname, '../../src', path), 'utf8');

/** The declarations of the first rule whose selector list is exactly `selector`. */
function rule(sheet: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const found = new RegExp(`(?:^|\\}|\\*/)\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(sheet);
  if (found === null) throw new Error(`no rule for ${selector}`);
  return found[1]!;
}

const shell = css('shell/AppShell.css');

describe('viewport-layout R37 floating layout', () => {
  it('R37 the shell gap and radius are tokens of the shell, 8 px, and the four stage lengths follow the panel widths and the top bar', () => {
    const root = rule(shell, '.app-shell');
    expect(root).toMatch(/--shell-gap:\s*8px/);
    expect(root).toMatch(/--shell-radius:\s*8px/);
    expect(root).toMatch(/--stage-left:\s*calc\(var\(--panel-left[^)]*\)\s*\+\s*2\s*\*\s*var\(--shell-gap\)\)/);
    expect(root).toMatch(/--stage-right:\s*calc\(var\(--panel-right[^)]*\)\s*\+\s*2\s*\*\s*var\(--shell-gap\)\)/);
    expect(root).toMatch(/--stage-top:\s*calc\(2\s*\*\s*var\(--shell-gap\)\s*\+\s*var\(--top-bar-height\)\)/);
    expect(root).toMatch(/--stage-bottom:\s*var\(--shell-gap\)/);
    expect(root).toMatch(/--top-bar-height:\s*44px/);
  });

  it('R37 the viewport fills the whole window behind the panels', () => {
    const viewport = rule(shell, '.app-shell__viewport');
    expect(viewport).toMatch(/position:\s*absolute/);
    expect(viewport).toMatch(/inset:\s*0/);
  });

  it('R37 each panel floats at the shell gap from the window, top to bottom, with the shell radius and clipped content', () => {
    const both = rule(shell, '.app-shell__left,\n.app-shell__right');
    expect(both).toMatch(/position:\s*absolute/);
    expect(both).toMatch(/top:\s*var\(--shell-gap\)/);
    expect(both).toMatch(/bottom:\s*var\(--shell-gap\)/);
    expect(both).toMatch(/border-radius:\s*var\(--shell-radius\)/);
    expect(both).toMatch(/overflow:\s*(hidden|clip)/);
    for (const side of ['left', 'right']) {
      const panel = rule(shell, `.app-shell__${side}`);
      expect(panel).toMatch(new RegExp(`${side}:\\s*var\\(--shell-gap\\)`));
      expect(panel).toMatch(new RegExp(`width:\\s*var\\(--panel-${side}`));
    }
  });

  it('R37 the top bar sits in the column between the panels, at the shell gap from the top, and lets the viewport receive the pointer between its sections', () => {
    const top = rule(shell, '.app-shell__top');
    expect(top).toMatch(/position:\s*absolute/);
    expect(top).toMatch(/top:\s*var\(--shell-gap\)/);
    expect(top).toMatch(/left:\s*calc\(var\(--panel-left[^)]*\)\s*\+\s*2\s*\*\s*var\(--shell-gap\)\)/);
    expect(top).toMatch(/right:\s*calc\(var\(--panel-right[^)]*\)\s*\+\s*2\s*\*\s*var\(--shell-gap\)\)/);
    expect(top).toMatch(/height:\s*var\(--top-bar-height\)/);
    expect(top).toMatch(/pointer-events:\s*none/);
  });

  it('R37 the top bar is two sections, each with its own panel background and the shell radius; the bar itself has none', () => {
    const bar = css('shell/TopBar.css');
    expect(rule(bar, '.top-bar')).not.toMatch(/background/);
    for (const section of ['.top-bar__name', '.top-bar__actions']) {
      const declarations = rule(bar, section);
      expect(declarations).toMatch(/background:\s*var\(--bg-panel\)/);
      expect(declarations).toMatch(/border-radius:\s*var\(--shell-radius/);
      expect(declarations).toMatch(/pointer-events:\s*auto/);
    }
  });

  it('R37 the gutter lies on the panel\'s inner edge, between the panel and the viewport, top to bottom like the panel', () => {
    const gutter = css('shell/PanelGutter.css');
    expect(rule(gutter, '.panel-gutter')).toMatch(/position:\s*absolute/);
    expect(rule(gutter, '.panel-gutter')).toMatch(/top:\s*var\(--shell-gap\)/);
    expect(rule(gutter, '.panel-gutter--left')).toMatch(/left:\s*calc\(var\(--shell-gap\)\s*\+\s*var\(--panel-left/);
    expect(rule(gutter, '.panel-gutter--right')).toMatch(/right:\s*calc\(var\(--shell-gap\)\s*\+\s*var\(--panel-right/);
  });

  it('R37 R31 the overlays that cover the viewport area (the Custom setup, the loading veil) veil the whole window and keep their card in the free part between the panels', () => {
    for (const [file, selector] of [['generation/ui/assignment/AssignmentOverlay.css', '.setup-overlay'], ['ui-kit/LoadingOverlay.css', '.loading-overlay']] as const) {
      const overlay = rule(css(file), selector);
      expect(overlay).toMatch(/inset:\s*0/);
      for (const side of ['top', 'right', 'bottom', 'left']) expect(overlay).toMatch(new RegExp(`padding:[^;]*--stage-${side}`));
    }
  });

  it('R37 the viewport controls add the stage lengths to their own offsets, so they stay in the free part of the viewport', () => {
    expect(rule(css('viewport/ui/ViewportCorner.css'), '.viewport-corner')).toMatch(/top:\s*calc\(var\(--stage-top,\s*0px\)\s*\+/);
    expect(rule(css('viewport/ui/ViewportCorner.css'), '.viewport-corner')).toMatch(/right:\s*calc\(var\(--stage-right,\s*0px\)\s*\+/);
    expect(rule(css('viewport/ui/ShortcutsPanel.css'), '.shortcuts-panel')).toMatch(/left:\s*calc\(var\(--stage-left,\s*0px\)\s*\+/);
    expect(rule(css('viewport/ui/ShortcutsPanel.css'), '.shortcuts-panel')).toMatch(/bottom:\s*calc\(var\(--stage-bottom,\s*0px\)\s*\+/);
    expect(rule(css('materialgen/preview/ui/openImageButton.css'), '.open-image')).toMatch(/right:\s*calc\(var\(--stage-right,\s*0px\)\s*\+/);
    expect(rule(css('materialgen/preview/ui/openImageButton.css'), '.open-image')).toMatch(/bottom:\s*calc\(var\(--stage-bottom,\s*0px\)\s*\+/);
    for (const [file, selector] of [['projection/mode/ui/ProjectionToolbar.css', '.projection-toolbar'], ['meshEdit/ui/MeshEditToolbar.css', '.mesh-bottom']] as const) {
      const toolbar = rule(css(file), selector);
      expect(toolbar).toMatch(/left:\s*calc\(var\(--stage-left,\s*0px\)\s*\+\s*\(100%\s*-\s*var\(--stage-left,\s*0px\)\s*-\s*var\(--stage-right,\s*0px\)\)\s*\/\s*2\)/); // centred in the free part
      expect(toolbar).toMatch(/bottom:\s*calc\(var\(--stage-bottom,\s*0px\)\s*\+/);
    }
    const badges = rule(css('projection/mode/ui/LayerBadges.css'), '.layer-badges');
    expect(badges).toMatch(/top:\s*calc\(var\(--stage-top,\s*0px\)\s*\+/);
    expect(badges).toMatch(/left:\s*calc\(var\(--stage-left,\s*0px\)\s*\+\s*\(100%/);
    const accent = rule(css('projection/mode/ui/AccentOverlay.css'), '.accent-overlay');
    expect(accent).toMatch(/top:\s*calc\(var\(--stage-top,\s*0px\)\s*\+/);
    expect(accent).toMatch(/left:\s*calc\(var\(--stage-left,\s*0px\)\s*\+/);
  });
});
