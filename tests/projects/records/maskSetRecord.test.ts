import { describe, expect, it } from 'vitest';
import { paletteFor } from '../../../src/materialMasks';
import { SET_SCHEMA_VERSION, migrateSavedSetRecord } from '../../../src/projects/records/savedSetRecord';
import { omit, roundTripped } from '../projectFixtures';
import { sampleNewSet } from '../store/storeFixtures';

type Json = Record<string, unknown>;

const component = (n: number) => ({ id: `set-1#${n}`, name: `part ${n}`, description: `what part ${n} is`, location: `where part ${n} is` });
const plan = (count = 3, patch: Json = {}): Json => ({
  albedoPictureId: 'pic-1',
  describeModelId: 'gpt-image-2.5-sunburst',
  userPrompt: '',
  components: Array.from({ length: count }, (_, k) => component(k)),
  palette: paletteFor(count),
  ...patch,
});
const stored = (overrides: Json = {}): Json => ({ ...(roundTripped(omit(sampleNewSet('set-1'), 'kind')) as Json), schemaVersion: SET_SCHEMA_VERSION, projectId: 'p1', ...overrides });
const maskSet = (planPatch: Json = {}, count = 3): Json => stored({ kind: 'mask', maskPlan: plan(count, planPatch) });
const failureOf = (raw: Json) => {
  const result = migrateSavedSetRecord(raw);
  if (result.ok) throw new Error('expected a failure');
  return result.error;
};

describe('set schema: kind and maskPlan', () => {
  it('mask-mode R21 bas-relief R11 engine R69 the set schema is 5', () => {
    expect(SET_SCHEMA_VERSION).toBe(5);
  });

  it('mask-mode R21 a version 2 set migrates to the current version as an albedo set with no plan', () => {
    const result = migrateSavedSetRecord({ ...stored(), schemaVersion: 2 });
    expect(result.ok && result.value.kind).toBe('albedo');
    expect(result.ok && result.value.schemaVersion).toBe(5);
    expect(result.ok && 'maskPlan' in result.value).toBe(false);
  });

  it('mask-mode R21 an albedo set reads back equal', () => {
    const raw = stored({ kind: 'albedo', enhancedPrompt: 'richer' });
    expect(migrateSavedSetRecord(raw)).toEqual({ ok: true, value: raw });
  });

  it('mask-mode R21 a mask set with a valid plan reads back equal, with and without matches', () => {
    const withoutMatches = maskSet();
    expect(migrateSavedSetRecord(withoutMatches)).toEqual({ ok: true, value: withoutMatches });
    const matches = [0, 1, 2].map((k) => ({ material: `mat ${k}`, top3: ['a', 'b', 'c'], kind: 'embedding' }));
    const withMatches = maskSet({ matches });
    expect(migrateSavedSetRecord(withMatches)).toEqual({ ok: true, value: withMatches });
  });

  it('mask-mode R21 two and ten components are accepted; one and eleven are corrupt', () => {
    expect(migrateSavedSetRecord(maskSet({}, 2)).ok).toBe(true);
    expect(migrateSavedSetRecord(maskSet({}, 10)).ok).toBe(true);
    const one = stored({ kind: 'mask', maskPlan: { ...plan(2), components: [component(0)], palette: paletteFor(1) } });
    expect(failureOf(one).code).toBe('corrupt');
    const eleven = stored({ kind: 'mask', maskPlan: { ...plan(10), components: Array.from({ length: 11 }, (_, k) => component(k)) } });
    expect(failureOf(eleven).code).toBe('corrupt');
  });

  it('mask-mode R21 a mask set with no plan, an albedo set with a plan, and a mask set with an enhanced prompt are corrupt', () => {
    expect(failureOf(stored({ kind: 'mask' })).code).toBe('corrupt');
    expect(failureOf(stored({ kind: 'albedo', maskPlan: plan() })).code).toBe('corrupt');
    expect(failureOf({ ...maskSet(), enhancedPrompt: 'x' }).code).toBe('corrupt');
  });

  it('mask-mode R21 an unknown kind is corrupt', () => {
    expect(failureOf(stored({ kind: 'normal' })).code).toBe('corrupt');
  });

  it('mask-mode R21 a palette of the wrong length, with a label out of order, or with a colour that is not the shared one is corrupt', () => {
    expect(failureOf(maskSet({ palette: paletteFor(4) })).code).toBe('corrupt');
    const swapped = paletteFor(3);
    swapped[0] = { ...swapped[0]!, label: 1 };
    expect(failureOf(maskSet({ palette: swapped })).code).toBe('corrupt');
    const recoloured = paletteFor(3).map((entry, k) => (k === 1 ? { ...entry, hex: '#123456' } : entry));
    expect(failureOf(maskSet({ palette: recoloured })).code).toBe('corrupt');
  });

  it('mask-mode R21 matches of another length, or of a bad shape, are corrupt', () => {
    expect(failureOf(maskSet({ matches: [{ material: 'm', top3: [], kind: 'embedding' }] })).code).toBe('corrupt');
    const bad = [0, 1, 2].map(() => ({ material: 'm', top3: [], kind: 'guess' }));
    expect(failureOf(maskSet({ matches: bad })).code).toBe('corrupt');
  });

  it('mask-mode R21 strings are trimmed and one longer than 2000 characters is corrupt', () => {
    const padded = [0, 1, 2].map((k) => ({ ...component(k), name: `  part ${k}  ` }));
    const result = migrateSavedSetRecord(maskSet({ components: padded, userPrompt: '  shiny  ' }));
    expect(result.ok && result.value.maskPlan?.components[0]?.name).toBe('part 0');
    expect(result.ok && result.value.maskPlan?.userPrompt).toBe('shiny');
    const long = [0, 1, 2].map((k) => ({ ...component(k), description: 'x'.repeat(2001) }));
    expect(failureOf(maskSet({ components: long })).code).toBe('corrupt');
  });

  it('mask-mode R21 a source albedo id that is empty is corrupt', () => {
    expect(failureOf(maskSet({ albedoPictureId: '' })).code).toBe('corrupt');
  });
});
