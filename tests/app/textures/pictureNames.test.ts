import { describe, expect, it } from 'vitest';
import { formatMadeAt, generatedFileName, generatedPictureName, originalFileName, originalPictureName } from '../../../src/app/textures/pictureNames';
import type { PictureRecord } from '../../../src/projects/records/pictureRecords';

const madeAt = new Date(2026, 9, 26, 10, 5, 7).toISOString(); // local time, so the expected text does not depend on the time zone
const picture = (channel: PictureRecord['channel']): PictureRecord => ({ id: 'p', channel, blobKey: 'pictures/p.png', width: 4, height: 4, createdAt: madeAt, origin: { kind: 'bake', setId: 's' } });

describe('pictureNames (textures R5, R6, R8)', () => {
  it('textures R8 a generated picture file is <channel>-<yyyy-mm-dd-hhmmss>.png', () => {
    expect(generatedFileName(picture('albedo'))).toBe('albedo-2026-10-26-100507.png');
    expect(generatedFileName(picture('rough'))).toBe('rough-2026-10-26-100507.png');
  });

  it('textures R8 an original picture file is <material name>-<channel>.png and the name cannot make a path', () => {
    expect(originalFileName('Body', 'albedo')).toBe('Body-albedo.png');
    expect(originalFileName('Arm/Left: 1', 'metal')).toBe('Arm_Left_ 1-metal.png');
  });

  it('textures R5 the picture name is "<channel> - <date and time>" and an original is "<material> <channel>"', () => {
    expect(generatedPictureName(picture('normal'))).toBe('normal - 2026-10-26 10:05');
    expect(originalPictureName('Material 1', 'albedo')).toBe('Material 1 albedo');
  });

  it('textures R2 the made-at text is the local date and time to the minute', () => {
    expect(formatMadeAt(madeAt)).toBe('2026-10-26 10:05');
  });

  it('textures R2 a time that cannot be read is shown as it is, not as NaN', () => {
    expect(formatMadeAt('not a time')).toBe('not a time');
  });
});
