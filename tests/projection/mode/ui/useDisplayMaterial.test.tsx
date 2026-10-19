// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { act } from 'react';
import type { Material } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDisplayMaterial } from '../../../../src/projection/mode/ui/useDisplayMaterial';
import { createFakeProjectionSession } from '../fakeProjectionSession';

afterEach(cleanup);

function fakeViewport() {
  const shown: (Material | null)[] = [];
  return { viewport: { setProjectionMaterial: vi.fn((material: Material | null) => void shown.push(material)) }, shown };
}

describe('useDisplayMaterial', () => {
  it('R26 the session\'s display material goes to the viewport on entry', () => {
    const session = createFakeProjectionSession();
    const { viewport, shown } = fakeViewport();
    renderHook(() => useDisplayMaterial(session, viewport));
    expect(shown).toEqual([session.normalMaterial]);
  });

  it('R26 after every state-changed the viewport holds the current display material, the debug one while debug is on', () => {
    const session = createFakeProjectionSession();
    const { viewport, shown } = fakeViewport();
    renderHook(() => useDisplayMaterial(session, viewport));
    act(() => session.setSnapshot({ debugOn: true }));
    expect(shown.at(-1)).toBe(session.debugMaterial);
    act(() => session.setSnapshot({ debugOn: false }));
    expect(shown.at(-1)).toBe(session.normalMaterial);
  });

  it('R26 it clears the viewport and stops listening when it unmounts', () => {
    const session = createFakeProjectionSession();
    const { viewport, shown } = fakeViewport();
    const { unmount } = renderHook(() => useDisplayMaterial(session, viewport));
    unmount();
    expect(shown.at(-1)).toBeNull();
    expect(session.listenerCount('state-changed')).toBe(0);
    const count = shown.length;
    session.setSnapshot({ debugOn: true });
    expect(shown).toHaveLength(count);
  });
});
