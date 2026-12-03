import type { Page } from '@playwright/test';

export interface PickedFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

// Creates a project the way a person does: New project, a name, Upload model, then the file in the browser's file chooser.
export async function createProjectFromModel(page: Page, file: PickedFile, projectName = 'Test project'): Promise<void> {
  await page.getByRole('button', { name: 'New project' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Project name' }).fill(projectName);
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: 'Upload model' }).click();
  await (await chooser).setFiles(file);
  await dialog.getByRole('button', { name: 'Create project' }).click(); // projects R18: the texture size step, left at its default
}
