import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Manual release check: the engine's allocation ledger against the driver's memory.used (nvidia-smi) at a 2K and a 4K atlas.
// The driver number includes everything else on the GPU, so each stage is read as a delta from the "before session" stage and only
// once the number has stopped moving. The PoC agreed within 10-25 MiB (research/poc/results.md); the 2K run must agree within TOLERANCE_MIB.
// Run: npx playwright test -c playwright.manual.config.ts   (tables are written to research/release/).
const MODEL = 'T-skarrik-21k.glb';
const TOLERANCE_MIB = 30;
const SETTLE_SAMPLES = 4;
const SETTLE_SPREAD_MIB = 3;
const SETTLE_LIMIT_MS = 30_000;
const SAMPLE_INTERVAL_MS = 250;

// Whole-GPU memory.used from nvidia-smi: includes every other program on the GPU, so it moves for reasons unrelated to the test.
const readTotalUsedMiB = (): number => Number(execFileSync('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits'], { encoding: 'utf8' }).trim().split('\n')[0]);

// Dedicated GPU memory of one process (the browser's GPU process) from the Windows "GPU Process Memory" counter: the same
// driver accounting as nvidia-smi, restricted to the process that holds the engine's textures.
const readProcessUsedMiB = (pid: number): number => {
  const script = `$s = (Get-Counter '\\GPU Process Memory(pid_${pid}_*)\\Dedicated Usage').CounterSamples; [math]::Round(($s | Measure-Object CookedValue -Sum).Sum / 1MB, 1)`;
  return Number(execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim());
};
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// Polls until the last few readings agree (the driver releases and allocates in the background), then returns their median.
async function readSettledMiB(read: () => number): Promise<number> {
  const recent: number[] = [];
  const startedAt = Date.now();
  while (Date.now() - startedAt < SETTLE_LIMIT_MS) {
    recent.push(read());
    if (recent.length > SETTLE_SAMPLES) recent.shift();
    if (recent.length === SETTLE_SAMPLES && Math.max(...recent) - Math.min(...recent) <= SETTLE_SPREAD_MIB) break;
    await pause(SAMPLE_INTERVAL_MS);
  }
  return [...recent].sort((a, b) => a - b)[Math.floor(recent.length / 2)]!;
}

interface StageRow {
  stage: string;
  ledgerMiB: number;
  measuredMiB: number; // the browser's GPU process, delta from "before session"
  totalMiB: number; // whole GPU, delta from "before session" (for reference only)
}

for (const atlasPx of [2048, 4096]) {
  test(`VRAM ledger against nvidia-smi at a ${atlasPx} atlas on ${MODEL}`, async ({ page }) => {
    const rows: StageRow[] = [];
    let baselineMiB = 0;
    let baselineTotalMiB = 0;
    let gpuPid = 0;
    await page.exposeFunction('vramMark', async (stage: string, ledgerMiB: number) => {
      const used = await readSettledMiB(() => readProcessUsedMiB(gpuPid));
      const total = await readSettledMiB(readTotalUsedMiB);
      if (stage === 'before session') {
        baselineMiB = used;
        baselineTotalMiB = total;
      }
      rows.push({ stage, ledgerMiB: Math.round(ledgerMiB * 10) / 10, measuredMiB: Math.round((used - baselineMiB) * 10) / 10, totalMiB: total - baselineTotalMiB });
    });
    await page.goto('/tests/gpu/harness.html');
    await page.waitForFunction(() => 'harness' in window);
    const browserSession = await page.context().browser()!.newBrowserCDPSession();
    const processes = (await browserSession.send('SystemInfo.getProcessInfo')) as { processInfo: { type: string; id: number }[] };
    gpuPid = processes.processInfo.find((p) => p.type === 'GPU')!.id;
    const result = await page.evaluate(([name, size]) => window.harness.sessionVramFixture(name as string, size as number), [MODEL, atlasPx]);
    expect(result.errorCode).toBeUndefined();

    const table = [
      `| stage | ledger MiB | GPU process delta MiB | difference | whole GPU delta MiB (nvidia-smi) |`,
      `|---|---|---|---|---|`,
      ...rows.map((r) => `| ${r.stage} | ${r.ledgerMiB} | ${r.measuredMiB} | ${Math.round((r.measuredMiB - r.ledgerMiB) * 10) / 10} | ${r.totalMiB} |`),
    ].join('\n');
    mkdirSync('research/release', { recursive: true });
    writeFileSync(`research/release/vram-check-${atlasPx}.md`, `# VRAM check, ${atlasPx} atlas, ${MODEL}, ${new Date().toISOString()}\nBaseline (before session): GPU process ${baselineMiB} MiB, whole GPU ${baselineTotalMiB} MiB.\n\n${table}\n`);
    console.log(table);

    // Judged at the 2K atlas, the size of R35's budget. At 4K the driver holds and frees the atlas-sized capture buffers long after
    // the baseline is read, so the deltas swing by more than 100 MiB in both directions; that run is recorded for reference only.
    // "after bake" is not judged: the browser keeps the bake's shaders and read-back buffers until the session is disposed.
    if (atlasPx === 2048) {
      for (const stage of ['steady', 'in stroke', 'after stroke']) {
        const row = rows.find((r) => r.stage === stage)!;
        expect(Math.abs(row.measuredMiB - row.ledgerMiB), stage).toBeLessThanOrEqual(TOLERANCE_MIB);
      }
      expect(rows.find((r) => r.stage === 'after dispose')!.measuredMiB, 'after dispose').toBeLessThanOrEqual(TOLERANCE_MIB);
    }
  });
}
