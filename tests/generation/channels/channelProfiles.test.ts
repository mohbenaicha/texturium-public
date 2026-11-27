import { describe, expect, it } from 'vitest';
import { CHANNEL_PROFILES } from '../../../src/generation/channels/channelProfiles';
import { channelPanelFields, type GenerateChannel } from '../../../src/generation/channels/describeChannelAvailability';

const CHANNELS = Object.keys(CHANNEL_PROFILES) as GenerateChannel[];

describe('CHANNEL_PROFILES', () => {
  it('normal-map R1: lists Albedo, Normal and Metal-Roughness in the order of the toggle', () => {
    expect(CHANNELS).toEqual(['albedo', 'normal', 'metal-rough']);
  });

  it.each(CHANNELS)('normal-map R4, mask-generation R2: the panel fields of %s are its profile fields', (channel) => {
    expect(channelPanelFields(channel)).toEqual(CHANNEL_PROFILES[channel].fields);
  });

  it.each(CHANNELS)('generate R10: every step of %s appears once, and one of them is the image request', (channel) => {
    const steps = CHANNEL_PROFILES[channel].steps.map((entry) => entry.step);
    expect(new Set(steps).size).toBe(steps.length);
    expect(steps).toContain('generate');
  });
});
