export interface CloseProjectSteps {
  saveThumbnail(): Promise<unknown>;
  forgetOpenProject(): Promise<unknown>;
  showList(): void;
  isStillOpen(): boolean; // false once this project's view has been left
}

/**
 * Closes the open project: thumbnail first, then it stops being the one reopened at the next start, then the list shows.
 * If the view was left meanwhile (another project was opened), the later steps are skipped so they cannot undo the newer navigation.
 */
export async function closeProject(steps: CloseProjectSteps): Promise<void> {
  try {
    await steps.saveThumbnail();
  } catch {
    // a missing thumbnail must not keep the project open
  }
  if (!steps.isStillOpen()) return;
  await steps.forgetOpenProject();
  if (steps.isStillOpen()) steps.showList();
}
