import { describe, expect, it } from 'vitest';
import { paletteFor } from '../../../src/materialMasks';
import { SET_SCHEMA_VERSION, migrateSavedSetRecord } from '../../../src/projects/records/savedSetRecord';
import { omit, roundTripped } from '../projectFixtures';
import { sampleNewSet } from '../store/storeFixtures';

type Json = Record<string, unknown>;

const component = (n: number, id?: string): Json => ({ ...(id === undefined ? {} : { id }), name: `part ${n}`, description: `what part ${n} is`, location: `where part ${n} is` });
const plan = (components: Json[], patch: Json = {}): Json => ({
  albedoPictureId: 'pic-1',
  describeModelId: 'gpt-image-2.5-sunburst',
  userPrompt: '',
  components,
  palette: paletteFor(Math.min(components.length, 10)),
  ...patch,
});
const stored = (overrides: Json = {}): Json => ({ ...(roundTripped(omit(sampleNewSet('set-1'), 'kind')) as Json), schemaVersion: SET_SCHEMA_VERSION, projectId: 'p1', ...overrides });
const maskSet = (components: Json[], planPatch: Json = {}): Json => stored({ kind: 'mask', maskPlan: plan(components, planPatch) });
const read = (raw: Json) => migrateSavedSetRecord(raw);
const idsOf = (raw: Json): string[] | undefined => {
  const result = read(raw);
  return result.ok ? result.value.maskPlan?.components.map((c) => (c as { id: string }).id) : undefined;
};

describe('mask plan: component ids, replaceCurrent and a null source albedo (mask-mode R25, R27)', () => {
  it('mask-mode R27 a component id is kept by the reader', () => {
    expect(idsOf(maskSet([component(0, 'a'), component(1, 'b')]))).toEqual(['a', 'b']);
  });

  it('mask-mode R27 a set saved before ids existed gets <setId>#<k>', () => {
    expect(idsOf(maskSet([component(0), component(1), component(2)]))).toEqual(['set-1#0', 'set-1#1', 'set-1#2']);
  });

  it('mask-mode R27 an id shorter than 1 or longer than 64 characters is corrupt', () => {
    expect(read(maskSet([component(0, ''), component(1, 'b')])).ok).toBe(false);
    expect(read(maskSet([component(0, 'x'.repeat(65)), component(1, 'b')])).ok).toBe(false);
    expect(read(maskSet([component(0, 'x'.repeat(64)), component(1, 'b')])).ok).toBe(true);
  });

  it('mask-mode R27 two components of one set with the same id make the set corrupt', () => {
    const result = read(maskSet([component(0, 'same'), component(1, 'same')]));
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error.code).toBe('corrupt');
  });

  it('mask-mode R25 replaceCurrent true and false round-trip; absent reads as false', () => {
    const on = read(maskSet([component(0, 'a'), component(1, 'b')], { replaceCurrent: true }));
    expect(on.ok && on.value.maskPlan?.replaceCurrent).toBe(true);
    const off = read(maskSet([component(0, 'a'), component(1, 'b')], { replaceCurrent: false }));
    expect(off.ok && off.value.maskPlan?.replaceCurrent).toBe(false);
    const absent = read(maskSet([component(0, 'a'), component(1, 'b')]));
    expect(absent.ok && (absent.value.maskPlan?.replaceCurrent ?? false)).toBe(false);
  });

  it('mask-mode R25 a replaceCurrent that is not a boolean is corrupt', () => {
    expect(read(maskSet([component(0, 'a'), component(1, 'b')], { replaceCurrent: 'yes' })).ok).toBe(false);
  });

  it('mask-mode R13 a plan whose source albedo is null (the model\'s own albedo) reads, and an empty string is still corrupt', () => {
    const own = read(maskSet([component(0, 'a'), component(1, 'b')], { albedoPictureId: null }));
    expect(own.ok && own.value.maskPlan?.albedoPictureId).toBeNull();
    expect(read(maskSet([component(0, 'a'), component(1, 'b')], { albedoPictureId: '' })).ok).toBe(false);
  });

  it('mask-mode R27 a plan with ids written and read again is equal (no field dropped)', () => {
    const raw = maskSet([component(0, 'a'), component(1, 'b')], { replaceCurrent: true });
    const first = read(raw);
    if (!first.ok) throw new Error('read failed');
    expect(read(roundTripped(first.value) as Json)).toEqual(first);
  });

  it('mask-mode R21 a set still holds 2 to 10 components', () => {
    const eleven = Array.from({ length: 11 }, (_, k) => component(k, `c${k}`));
    expect(read(maskSet(eleven, { palette: paletteFor(10) })).ok).toBe(false);
  });
});
