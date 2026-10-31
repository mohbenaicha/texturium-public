import { afterEach, describe, expect, it, vi } from 'vitest';
import { logGenerateText } from '../../src/app/logGenerateText';

afterEach(() => vi.restoreAllMocks());

describe('logGenerateText', () => {
  it('R35 one console group titled with the label in bold orange, one info line per paragraph, then the group ends', () => {
    const calls: string[] = [];
    vi.spyOn(console, 'group').mockImplementation((...args: unknown[]) => void calls.push(`group:${String(args[0])}|${String(args[1])}`));
    vi.spyOn(console, 'info').mockImplementation((...args: unknown[]) => void calls.push(`info:${String(args[0])}`));
    vi.spyOn(console, 'groupEnd').mockImplementation(() => void calls.push('end'));
    logGenerateText('[generate] image prompt', 'first paragraph\n\nsecond paragraph\n\n\nthird');
    expect(calls).toEqual([
      'group:%c[generate] image prompt|color: #e58a1f; font-weight: bold',
      'info:first paragraph',
      'info:second paragraph',
      'info:third',
      'end',
    ]);
  });

  it('R35 an empty text logs the group with no lines', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'group').mockImplementation(() => undefined);
    vi.spyOn(console, 'groupEnd').mockImplementation(() => undefined);
    logGenerateText('[generate] enhancer answer', '  ');
    expect(info).not.toHaveBeenCalled();
  });
});
