import { defineConfig } from '@playwright/test';
import baseConfig from './playwright.config';

// Release-time checks that are not part of the normal run (they need the real GPU and nvidia-smi): `npx playwright test -c playwright.manual.config.ts`.
export default defineConfig({
  ...baseConfig,
  testMatch: '**/*.manual.ts',
  timeout: 600_000,
});
