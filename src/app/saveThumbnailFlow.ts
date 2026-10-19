import type { ProjectStore } from '../projects/ProjectStore';
import type { Viewport } from '../viewport';

export interface SaveThumbnailDeps {
  viewport: Pick<Viewport, 'captureThumbnail'>;
  store: Pick<ProjectStore, 'saveThumbnail'>;
}

/**
 * Stores the viewport's current view as the project's list thumbnail.
 * Returns whether it was stored; a failed capture or write is not worth interrupting the user, so it never throws.
 */
export async function saveThumbnailFlow(projectId: string, { viewport, store }: SaveThumbnailDeps): Promise<boolean> {
  try {
    const stored = await store.saveThumbnail(projectId, await viewport.captureThumbnail());
    return stored.ok;
  } catch {
    return false;
  }
}
