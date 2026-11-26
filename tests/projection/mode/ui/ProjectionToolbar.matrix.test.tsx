// @vitest-environment jsdom
// The toolbar state matrix (mode R6-R8, R13, R14, R26-R30, R38-R40, engine R57): every control against every other, and every action after every other.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionSnapshot } from '../../../../src/projection/engine';
import { createModeStore } from '../../../../src/projection/mode/modeStore';
import { ProjectionToolbar } from '../../../../src/projection/mode/ui/ProjectionToolbar';
import { createFakeProjectionSession } from '../fakeProjectionSession';

afterEach(cleanup);

type Kind = 'albedo' | 'mask';
type Phase = 'ready' | 'rebuilding' | 'baking';

function mountToolbar(snapshot: Partial<SessionSnapshot>, locked = false) {
  const store = createModeStore();
  const session = createFakeProjectionSession(snapshot);
  render(
    <ProjectionToolbar session={session} store={store} bakeSizePx={1024} closeOpenStroke={vi.fn()} onEdited={vi.fn()} onExit={vi.fn(async () => undefined)} onBake={vi.fn(async () => undefined)} onError={vi.fn()} locked={locked} />,
  );
  return { store, session };
}

const existingName = (kind: Kind): string => (kind === 'mask' ? 'Existing masks' : 'Existing texture');
const switchOf = (name: string): HTMLInputElement => screen.getByRole('switch', { name }) as HTMLInputElement;
const buttonOf = (name: string): HTMLButtonElement => screen.getByRole('button', { name }) as HTMLButtonElement;

// A browser sends no click to a disabled input (jsdom's fireEvent does): true when the click was sent.
function clickEnabled(control: HTMLInputElement): boolean {
  if (control.disabled) return false;
  fireEvent.click(control);
  return true;
}

// What each control must be, from the rules alone (never from the component): editable = ready and not locked; the Existing switch may always be
// turned OFF while it is on, and is otherwise off-limits when nothing exists or the Debug view is on.
function expectedExistingDisabled(editable: boolean, available: boolean, debugOn: boolean, existingOn: boolean): boolean {
  return !editable || (!existingOn && (!available || debugOn));
}

describe('toolbar state matrix: every control for every combination of kind, phase, lock and view switches', () => {
  const kinds: Kind[] = ['albedo', 'mask'];
  const phases: Phase[] = ['ready', 'rebuilding', 'baking'];
  const flags = [false, true];
  for (const kind of kinds) {
    for (const phase of phases) {
      for (const locked of flags) {
        for (const available of flags) {
          // Debug and Existing never show together, so the combination "both on" does not exist.
          for (const [debugOn, existingOn] of [[false, false], [true, false], [false, true]] as const) {
            if (existingOn && !available) continue; // nothing to show: the engine keeps the switch off
            const title = `mode R39 ${kind} / ${phase} / locked ${locked} / available ${available} / debug ${debugOn} / existing ${existingOn}`;
            it(title, () => {
              mountToolbar({ kind, ...(kind === 'mask' ? { maxActiveLayers: 1, underlay: true } : {}), phase, debugOn, existingOn, existingAvailable: available }, locked);
              const editable = phase === 'ready' && !locked;
              const exitOff = locked || phase === 'baking';
              expect(switchOf('Debug view').disabled).toBe(!editable);
              expect(switchOf('Debug view').checked).toBe(debugOn);
              expect(switchOf(existingName(kind)).disabled).toBe(expectedExistingDisabled(editable, available, debugOn, existingOn));
              expect(switchOf(existingName(kind)).checked).toBe(existingOn);
              expect(switchOf('Fill gaps').disabled).toBe(!editable);
              expect(buttonOf('Reset').disabled).toBe(!editable);
              expect(buttonOf('Exit').disabled).toBe(exitOff);
              expect(buttonOf(kind === 'mask' ? 'Bake masks' : 'Bake').disabled).toBe(!editable);
              expect((screen.getByRole('slider', { name: /Max angle/ }) as HTMLInputElement).disabled).toBe(!editable);
              if (kind === 'mask') expect((screen.getByRole('slider', { name: /Mask opacity/ }) as HTMLInputElement).disabled).toBe(!editable);
              // Whatever the combination, a switch that is on can be turned off whenever the toolbar is editable.
              if (editable && debugOn) expect(switchOf('Debug view').disabled).toBe(false);
              if (editable && existingOn) expect(switchOf(existingName(kind)).disabled).toBe(false);
            });
          }
        }
      }
    }
  }
});

interface Model {
  debugOn: boolean;
  existingOn: boolean;
  available: boolean;
  fill: boolean;
  angle: number; // the set's max angle
  layerMode: boolean; // mode R38: only Layer mode's slider shows it; Brush mode's holds the brush angle, 90 until moved
}

type ActionName = 'click Debug' | 'click Existing' | 'click Fill gaps' | 'switch Blend mode' | 'drop existing image' | 'give existing image' | 'rebuild and click all' | 'change Max angle';
const ACTIONS: ActionName[] = ['click Debug', 'click Existing', 'click Fill gaps', 'switch Blend mode', 'drop existing image', 'give existing image', 'rebuild and click all', 'change Max angle'];

// Applies one action to the mounted toolbar and to the model that predicts it (the rules of mode R39/R40 and engine R57, written once).
function applyAction(action: ActionName, kind: Kind, harness: ReturnType<typeof mountToolbar>, model: Model): void {
  const existing = existingName(kind);
  switch (action) {
    case 'click Debug': {
      if (clickEnabled(switchOf('Debug view'))) {
        model.debugOn = !model.debugOn;
        if (model.debugOn) model.existingOn = false;
      }
      return;
    }
    case 'click Existing': {
      if (clickEnabled(switchOf(existing))) model.existingOn = !model.existingOn;
      return;
    }
    case 'click Fill gaps': {
      if (clickEnabled(switchOf('Fill gaps'))) model.fill = !model.fill;
      return;
    }
    case 'switch Blend mode':
      model.layerMode = !model.layerMode;
      act(() => harness.store.getState().toggleMode());
      return;
    case 'drop existing image':
      model.available = false;
      model.existingOn = false; // engine R57: with nothing to show the view is off
      act(() => harness.session.setSnapshot({ existingAvailable: false, existingOn: false }));
      return;
    case 'give existing image':
      model.available = true;
      act(() => harness.session.setSnapshot({ existingAvailable: true }));
      return;
    case 'rebuild and click all':
      // While the graphics rebuild every switch is off (a browser sends no click to a disabled switch); afterwards everything is as it was.
      act(() => harness.session.setSnapshot({ phase: 'rebuilding' }));
      for (const name of ['Debug view', existing, 'Fill gaps']) expect(switchOf(name).disabled).toBe(true);
      act(() => harness.session.setSnapshot({ phase: 'ready' }));
      return;
    case 'change Max angle':
      model.angle = model.angle === 90 ? 45 : 90;
      act(() => void harness.session.setMaxAngle(model.angle));
      return;
  }
}

function expectToolbarMatches(kind: Kind, model: Model, history: string): void {
  const existing = existingName(kind);
  const debug = switchOf('Debug view');
  const exist = switchOf(existing);
  const where = `after ${history}`;
  expect(debug.checked, `Debug view ${where}`).toBe(model.debugOn);
  expect(exist.checked, `${existing} ${where}`).toBe(model.existingOn);
  expect(switchOf('Fill gaps').checked, `Fill gaps ${where}`).toBe(model.fill);
  expect(debug.checked && exist.checked, `Debug and ${existing} both on ${where}`).toBe(false);
  expect(exist.disabled, `${existing} disabled ${where}`).toBe(expectedExistingDisabled(true, model.available, model.debugOn, model.existingOn));
  expect(debug.disabled, `Debug view disabled ${where}`).toBe(false); // always editable here, and a switch that is on can always be turned off
  expect(switchOf('Fill gaps').disabled, `Fill gaps disabled ${where}`).toBe(false);
  expect((screen.getByRole('slider', { name: /Max angle/ }) as HTMLInputElement).value, `Max angle ${where}`).toBe(String(model.layerMode ? model.angle : 90));
}

describe('toolbar state matrix: every action after every other (three in a row, from every start)', () => {
  const kinds: Kind[] = ['albedo', 'mask'];
  for (const kind of kinds) {
    for (const startAvailable of [true, false]) {
      it(`mode R39 ${kind}, existing image ${startAvailable ? 'present' : 'absent'}: all ${ACTIONS.length ** 3} sequences keep every switch in line with the rules`, () => {
        for (const first of ACTIONS) {
          for (const second of ACTIONS) {
            for (const third of ACTIONS) {
              const harness = mountToolbar({ kind, ...(kind === 'mask' ? { maxActiveLayers: 1 } : {}), existingAvailable: startAvailable });
              const model: Model = { debugOn: false, existingOn: false, available: startAvailable, fill: false, angle: 90, layerMode: false };
              const done: string[] = [];
              for (const action of [first, second, third]) {
                applyAction(action, kind, harness, model);
                done.push(action);
                expectToolbarMatches(kind, model, done.join(' > '));
              }
              cleanup();
            }
          }
        }
      }, 120_000);
    }
  }
});
