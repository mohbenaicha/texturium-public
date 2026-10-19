import type { ProjectStore } from '../projects/ProjectStore';
import type { Viewport } from '../viewport';

export interface SaveThumbnailDeps {
  viewport: Pick<Viewport, 'captureThumbnail'>;
  store: Pick<ProjectStore, 'saveThumbnail'>;
  shouldSave?: () => boolean; // asked after the capture and before the write; false skips the write (the view closed or lost its lock meanwhile)
}

/**
 * Stores the viewport's current view as the project's list thumbnail.
 * Returns whether it was stored; a failed capture or write is not worth interrupting the user, so it never throws.
 */
export async function saveThumbnailFlow(projectId: string, { viewport, store, shouldSave }: SaveThumbnailDeps): Promise<boolean> {
  try {
    const picture = await viewport.captureThumbnail();
    if (shouldSave !== undefined && !shouldSave()) return false;
    const stored = await store.saveThumbnail(projectId, picture);
    return stored.ok;
  } catch {
    return false;
  }
}
