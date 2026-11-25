import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PICTURE_ID, createSessionFixture, tagOf } from './sessionFixtures';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('NormalReauthorSession: the preview (normal-reauthor R3, R21)', () => {
  it('normal-reauthor R3 before a panel is open there is no preview', () => {
    expect(createSessionFixture().session.getPreview()).toBeNull();
  });

  it('normal-reauthor R3 opening an adopted picture previews its own file, with no extra read', async () => {
    const fixture = createSessionFixture();
    await fixture.session.open(PICTURE_ID);
    expect(tagOf(fixture.session.getPreview()!)).toEqual([45, 0, 0]);
    expect(fixture.reads).toEqual(['pictures/pic-n1.png']);
    expect(fixture.decodes).toBe(1);
  });

  it('normal-reauthor R3 opening a picture with a recipe previews the stored picture, not the base', async () => {
    const fixture = createSessionFixture({ recipe: true });
    await fixture.session.open(PICTURE_ID);
    expect(fixture.reads).toEqual(['normals/base-1.png', 'pictures/pic-n1.png']);
    expect(fixture.decodes).toBe(2);
    expect(fixture.session.getPreview()).not.toBeNull();
  });

  it('normal-reauthor R3 a stored picture that cannot be read leaves the preview empty and the panel open', async () => {
    const fixture = createSessionFixture({ recipe: true });
    fixture.blobs.delete('pictures/pic-n1.png');
    await fixture.session.open(PICTURE_ID);
    expect(fixture.session.getState().phase).toBe('open');
    expect(fixture.session.getPreview()).toBeNull();
  });

  it('normal-reauthor R3 a finished job replaces the preview with the pixels the viewport shows', async () => {
    const fixture = createSessionFixture();
    await fixture.session.open(PICTURE_ID);
    fixture.session.release({ slopeDeg: 60 });
    expect(tagOf(fixture.session.getPreview()!)).toEqual([45, 0, 0]); // the old picture stays until the job is done
    fixture.lastWorker().answer();
    expect(tagOf(fixture.session.getPreview()!)).toEqual([60, 4, 0]);
    expect(fixture.shown.map((entry) => entry.params)).toEqual([[60, 4, 0]]);
  });

  it('normal-reauthor R21 closing the panel drops the preview', async () => {
    const fixture = createSessionFixture();
    await fixture.session.open(PICTURE_ID);
    await fixture.session.close();
    expect(fixture.session.getPreview()).toBeNull();
  });
});
