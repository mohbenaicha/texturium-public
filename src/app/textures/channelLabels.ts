import type { TextureChannel } from '../../viewport';

export const TEXTURE_CHANNELS: TextureChannel[] = ['albedo', 'normal', 'rough', 'metal', 'occlusion'];

const LABELS: Record<TextureChannel, string> = { albedo: 'Albedo', normal: 'Normal', rough: 'Rough', metal: 'Metal', occlusion: 'Occlusion' };

export const channelLabel = (channel: TextureChannel): string => LABELS[channel];
