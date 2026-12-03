import { SegmentedControl } from '../../ui-kit';
import { CHANNEL_PROFILES } from '../channels/channelProfiles';
import type { ChannelAvailabilityMap, GenerateChannel } from '../channels/describeChannelAvailability';

interface ChannelToggleProps {
  value: GenerateChannel;
  availability: ChannelAvailabilityMap; // normal-map R2: which options can be chosen, and why not
  onChange: (channel: GenerateChannel) => void;
  disabled?: boolean; // a run is going: the channel it started with stays
}

const CHANNELS = Object.keys(CHANNEL_PROFILES) as GenerateChannel[];

// normal-map R1, R2: Albedo | Normal | Metal-Roughness. An option that cannot be chosen now says why in its tooltip.
export function ChannelToggle({ value, availability, onChange, disabled = false }: ChannelToggleProps): React.JSX.Element {
  const options = CHANNELS.map((channel) => {
    const state = availability[channel];
    const { label, hint } = CHANNEL_PROFILES[channel];
    return { value: channel, label, disabled: !state.enabled, hint: state.enabled ? hint : (state.reason ?? hint) };
  });
  return <SegmentedControl tutorial="generate-channel" label="Channel" hint="Which material map to generate." options={options} value={value} onChange={onChange} disabled={disabled} />;
}
