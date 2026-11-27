import { clampReauthorParams, paramsForBaseKind } from '../../normalRecipe/clampReauthorParams';
import type { ProjectStore } from '../ProjectStore';
import { normalBaseBlobKey, type NormalRecipeRecord } from '../records/normalRecipeRecord';
import type { PictureRecord } from '../records/pictureRecords';
import type { ProjectRecord } from '../records/projectRecords';
import { StoreAbort, storeFailure, type StoreResult } from '../storeError';
import { pictureFileQueueOf } from './pictureFileQueue';
import { readProjectOrAbort, timestampOf, touchProject, type StoreContext } from './storeContext';
import { writeFilesThenCommit, type CommitDecision } from './writeFilesThenCommit';

type NormalRecipeMethods = Pick<ProjectStore, 'attachNormalRecipe' | 'saveNormalEdit'>;

const isGeneratedNormal = (picture: PictureRecord | undefined): picture is PictureRecord => picture !== undefined && picture.channel === 'normal' && picture.origin.kind === 'generate';
const recipeOf = (project: ProjectRecord, pictureId: string): NormalRecipeRecord | undefined => project.normalRecipes?.find((recipe) => recipe.pictureId === pictureId);
const abortWith = (failure: StoreResult<never>): never => {
  if (failure.ok) throw new Error('not a failure');
  throw new StoreAbort(failure.error);
};

export function createNormalRecipeOperations(context: StoreContext): NormalRecipeMethods {
  const { database, blobs } = context;

  return {
    // R17: the base file first, then the record, so a recipe never points at a missing file; a crash leaves a stray file at worst (the sweep removes it).
    attachNormalRecipe: (projectId, input) =>
      pictureFileQueueOf(blobs).run(async (): Promise<StoreResult<NormalRecipeRecord>> => {
        const loaded = await database.run(['projects'], 'readonly', (tx) => readProjectOrAbort(tx, projectId));
        if (!loaded.ok) return loaded;
        const picture = loaded.value.pictures.find((candidate) => candidate.id === input.pictureId);
        if (picture === undefined) return storeFailure('not-found', 'That picture no longer exists.');
        if (!isGeneratedNormal(picture) || recipeOf(loaded.value, picture.id) !== undefined) return storeFailure('corrupt', 'That picture cannot take a normal map recipe.');
        const baseBlobKey = normalBaseBlobKey(context.newId());
        return writeFilesThenCommit(context, projectId, [{ key: baseBlobKey, content: input.base }], ['projects'], async (tx) => {
          const params = paramsForBaseKind(clampReauthorParams(input.params), input.baseKind);
          const recipe: NormalRecipeRecord = { pictureId: picture.id, baseBlobKey, baseKind: input.baseKind, params, createdAt: timestampOf(context) };
          await readProjectOrAbort(tx, projectId);
          await touchProject(tx, context, projectId, (project) => ({ ...project, normalRecipes: [...(project.normalRecipes ?? []), recipe] }));
          return { value: recipe, obsoleteKeys: [] };
        });
      }),

    // R13: new files under new keys (the base only when there is no recipe yet), ONE record commit, then the old picture file; a picture deleted meanwhile answers 'gone' and nothing is written (I12).
    saveNormalEdit: (projectId, input) =>
      pictureFileQueueOf(blobs).run(async (): Promise<StoreResult<'saved' | 'gone'>> => {
        const loaded = await database.run(['projects'], 'readonly', (tx) => readProjectOrAbort(tx, projectId));
        if (!loaded.ok) return loaded;
        const picture = loaded.value.pictures.find((candidate) => candidate.id === input.pictureId);
        if (picture === undefined) return { ok: true, value: 'gone' };
        if (!isGeneratedNormal(picture)) return storeFailure('corrupt', 'That picture cannot take a normal map recipe.');
        const stored = recipeOf(loaded.value, picture.id);
        const hasRecipe = stored !== undefined;
        if (!hasRecipe && input.base === undefined) return storeFailure('corrupt', 'The first save of a normal map needs its base file.');
        const savedParams = paramsForBaseKind(clampReauthorParams(input.params), stored?.baseKind); // R13: a picture without a height has no Sharpness
        const newBaseKey = !hasRecipe ? normalBaseBlobKey(context.newId()) : undefined;
        const newPictureKey = `pictures/${picture.id}-${context.newId()}.png`;
        const baseFiles = newBaseKey !== undefined && input.base !== undefined ? [{ key: newBaseKey, content: input.base }] : [];
        return writeFilesThenCommit(context, projectId, [...baseFiles, { key: newPictureKey, content: input.png }], ['projects'], async (tx): Promise<CommitDecision<'saved' | 'gone'>> => {
          const project = await readProjectOrAbort(tx, projectId);
          const current = project.pictures.find((candidate) => candidate.id === picture.id);
          if (current === undefined) return { value: 'gone', obsoleteKeys: [], discardNewFiles: true };
          const existing = recipeOf(project, picture.id);
          if (existing === undefined && newBaseKey === undefined) return abortWith(storeFailure('corrupt', 'The first save of a normal map needs its base file.'));
          const recipe: NormalRecipeRecord = existing !== undefined ? { ...existing, params: savedParams } : { pictureId: picture.id, baseBlobKey: newBaseKey!, baseKind: 'normal', params: savedParams, createdAt: timestampOf(context) };
          await touchProject(tx, context, projectId, (next) => ({
            ...next,
            pictures: next.pictures.map((candidate) => (candidate.id === picture.id ? { ...candidate, blobKey: newPictureKey } : candidate)),
            normalRecipes: [...(next.normalRecipes ?? []).filter((candidate) => candidate.pictureId !== picture.id), recipe],
          }));
          return { value: 'saved', obsoleteKeys: [current.blobKey] };
        });
      }),
  };
}
