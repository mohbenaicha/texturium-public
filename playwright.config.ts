import { defineConfig } from '@playwright/test';

// Local runs use the machine's GPU through installed Chrome (reference run).
// CI sets GPU_BACKEND=swiftshader for the short smoke subset on software GL.
const useSoftwareGl = process.env['GPU_BACKEND'] === 'swiftshader';

export default defineConfig({
  testDir: 'tests',
  testMatch: ['gpu/**/*.spec.ts', 'ui/**/*.spec.ts', 'projects/**/*.spec.ts'],
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5391',
    channel: 'chrome',
    launchOptions: {
      args: [useSoftwareGl ? '--use-angle=swiftshader' : '--use-angle=d3d11', '--ignore-gpu-blocklist'],
    },
  },
  webServer: {
    command: 'npm run dev -- --port 5391 --strictPort',
    url: 'http://localhost:5391/tests/gpu/harness.html',
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
