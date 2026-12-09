import type { ReauthorParams } from '../../normalRecipe/reauthorParams';
import type { NormalBaseKind, NormalRecipeRecord } from '../records/normalRecipeRecord';
import type { StoreResult } from '../storeError';

export interface NormalRecipeStore {
  /**
   * Normal-reauthor R17: gives a generated normal picture that has no recipe one: the base file is written first, then the record (params clamped). A missing picture is `not-found`, a picture that cannot take one or already has one `corrupt`.
   */
  attachNormalRecipe(projectId: string, input: { pictureId: string; base: Blob; baseKind: NormalBaseKind; params: ReauthorParams }): Promise<StoreResult<NormalRecipeRecord>>;
  /**
   * Normal-reauthor R13, R16: new file(s) under new keys (the base only when the picture has no recipe, and then `base` is required), one record commit (recipe, params, the picture's key), then the old picture file.
   * The picture's id, slots and time stay. A picture that no longer exists answers `'gone'` and nothing is written (I12).
   */
  saveNormalEdit(projectId: string, input: { pictureId: string; png: Blob; params: ReauthorParams; base?: Blob }): Promise<StoreResult<'saved' | 'gone'>>;
}
