import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLayerClickGate } from '../../../../src/projection/mode/input/createLayerClickGate';

describe('createLayerClickGate', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = () => {
    const onSingle = vi.fn();
    const onDouble = vi.fn();
    return { onSingle, onDouble, gate: createLayerClickGate({ onSingle, onDouble }) };
  };

  it('mode R19 a single click toggles only after the 300 ms double-click window has passed', () => {
    const { gate, onSingle, onDouble } = setup();
    gate.click(2);
    vi.advanceTimersByTime(299);
    expect(onSingle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onSingle).toHaveBeenCalledExactlyOnceWith(2);
    expect(onDouble).not.toHaveBeenCalled();
  });

  it('mode R19 a second click on the same layer inside the window flashes and never toggles', () => {
    const { gate, onSingle, onDouble } = setup();
    gate.click(2);
    vi.advanceTimersByTime(200);
    gate.click(2);
    vi.advanceTimersByTime(1000);
    expect(onDouble).toHaveBeenCalledExactlyOnceWith(2);
    expect(onSingle).not.toHaveBeenCalled();
  });

  it('mode R19 a second click after the window is a new single click', () => {
    const { gate, onSingle, onDouble } = setup();
    gate.click(1);
    vi.advanceTimersByTime(400);
    gate.click(1);
    vi.advanceTimersByTime(400);
    expect(onSingle).toHaveBeenCalledTimes(2);
    expect(onDouble).not.toHaveBeenCalled();
  });

  it('mode R19 a click on another layer inside the window does not pair: the held toggle goes through at once', () => {
    const { gate, onSingle, onDouble } = setup();
    gate.click(0);
    vi.advanceTimersByTime(100);
    gate.click(3);
    expect(onSingle).toHaveBeenCalledExactlyOnceWith(0);
    vi.advanceTimersByTime(300);
    expect(onSingle).toHaveBeenLastCalledWith(3);
    expect(onSingle).toHaveBeenCalledTimes(2);
    expect(onDouble).not.toHaveBeenCalled();
  });

  it('mode R19 a third quick click starts over: flash, then a held single click', () => {
    const { gate, onSingle, onDouble } = setup();
    gate.click(4);
    gate.click(4);
    gate.click(4);
    expect(onDouble).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(300);
    expect(onSingle).toHaveBeenCalledExactlyOnceWith(4);
  });

  it('mode R19 dispose drops a held click without toggling', () => {
    const { gate, onSingle } = setup();
    gate.click(5);
    gate.dispose();
    vi.advanceTimersByTime(1000);
    expect(onSingle).not.toHaveBeenCalled();
  });
});
