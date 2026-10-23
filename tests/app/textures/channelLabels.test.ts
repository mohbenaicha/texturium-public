import { describe, expect, it } from 'vitest';
import { channelLabel, TEXTURE_CHANNELS } from '../../../src/app/textures/channelLabels';

describe('channelLabels', () => {
  it('viewport-layout R6 lists the four texture channels in the order albedo, normal, rough, metal', () => {
    expect(TEXTURE_CHANNELS).toEqual(['albedo', 'normal', 'rough', 'metal']);
  });

  it('viewport-layout R6 gives every channel a capitalised label', () => {
    expect(TEXTURE_CHANNELS.map(channelLabel)).toEqual(['Albedo', 'Normal', 'Rough', 'Metal']);
  });
});
