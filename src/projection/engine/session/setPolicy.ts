/** Which kind of projection a set is: the albedo colours of today, or flat material colours that become masks (projection/mask-mode). */
export type SetKind = 'albedo' | 'mask';

/** Only what changes how the engine behaves for a kind. What the toolbar offers is the mode's business (`MODE_AVAILABILITY`), not the engine's. */
export interface SetPolicy {
  blend: 'soft' | 'hard'; // soft: the weighted sum; hard: one layer wins each pixel
  upload: 'smooth' | 'palette-snap'; // palette-snap: every tile pixel becomes exactly a palette colour (or "sees nothing")
  fill: 'average' | 'pick'; // the bake's fill and dilation: pick keeps every texel one existing colour
  maxActiveLayers: number;
  underlay: boolean; // an albedo picture shown under the masks, with an opacity control
  levelRule?: boolean; // engine R60-R68: set per set, not per kind (an albedo set whose record says so)
}

// One table entry per kind: data, not branches (mask-mode architecture). Albedo equals the behaviour from before masks existed.
export const SET_KIND_POLICY: Readonly<Record<SetKind, SetPolicy>> = {
  albedo: { blend: 'soft', upload: 'smooth', fill: 'average', maxActiveLayers: 6, underlay: false },
  mask: { blend: 'hard', upload: 'palette-snap', fill: 'pick', maxActiveLayers: 1, underlay: true },
};

type NamedOperation = 'add' | 'remove' | 'equalize' | 'restore' | 'claim' | 'restoreAll';

// mask-mode R5: with a hard blend the brush's Add claims the surface for the active layer and Restore puts every layer back; the other names are stamped as given.
export function stampOpFor<T extends NamedOperation>(policy: Pick<SetPolicy, 'blend'>, op: T): T | 'claim' | 'restoreAll' {
  if (policy.blend !== 'hard') return op;
  if (op === 'add') return 'claim';
  if (op === 'restore') return 'restoreAll';
  return op;
}
