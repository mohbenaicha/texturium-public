import type { GenerateMode } from '../generateStore';
import type { GenerateChannel } from './describeChannelAvailability';

/** The kinds of run the panel can start. */
export type RunKindId = 'albedo' | 'albedo-custom' | 'masks' | 'masks-custom' | 'normal';

/** Generate R19, normal-map R7: the run a press of Generate starts for the panel's channel and mode. Normal has no Custom mode. */
export function pickRunKindId({ channel, mode }: { channel: GenerateChannel; mode: GenerateMode }): RunKindId {
  if (channel === 'normal') return 'normal';
  if (channel === 'metal-rough') return mode === 'custom' ? 'masks-custom' : 'masks';
  return mode === 'custom' ? 'albedo-custom' : 'albedo';
}
