import type { GenerateState } from '../generateStore';
import { describeChannelAvailability, type GenerateChannel } from './describeChannelAvailability';

export type ChannelScene = Pick<GenerateState, 'hasModel' | 'albedoInForce' | 'sourceIsSquare'>;

// normal-map R2: whether the channel could be used on this model, leaving a busy app out (a run, a bake or an open set does not unchoose a channel).
export const isChannelAvailable = (channel: GenerateChannel, scene: ChannelScene): boolean =>
  describeChannelAvailability({ hasModel: scene.hasModel, busy: false, setOpen: false, albedoInForce: scene.albedoInForce ?? { kind: 'none' }, sourceIsSquare: scene.sourceIsSquare })[channel].enabled;

// normal-map R3: a chosen channel that became unavailable reads as Albedo. Until the app has listed the model's materials, a choice stays.
export const settleChannel = (channel: GenerateChannel, scene: ChannelScene): GenerateChannel =>
  channel === 'albedo' || !scene.hasModel || scene.albedoInForce === null || isChannelAvailable(channel, scene) ? channel : 'albedo';
