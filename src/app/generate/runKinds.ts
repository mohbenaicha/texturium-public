// The registry of run kinds: a new run is one kind module and one line here, once pickRunKindId names it.
import type { RunKindId } from '../../generation';
import { albedoCustomRunKind } from './kinds/albedoCustomRunKind';
import { albedoRunKind } from './kinds/albedoRunKind';
import { masksCustomRunKind } from './kinds/masksCustomRunKind';
import { masksRunKind } from './kinds/masksRunKind';
import { normalRunKind } from './kinds/normalRunKind';
import type { RunKind } from './runKind';

export const RUN_KINDS = {
  albedo: albedoRunKind,
  'albedo-custom': albedoCustomRunKind,
  masks: masksRunKind,
  'masks-custom': masksCustomRunKind,
  normal: normalRunKind,
} satisfies Record<RunKindId, RunKind>;
