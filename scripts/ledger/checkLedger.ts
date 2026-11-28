// `npm run check:ledger [-- --base <ref>]`: prints every ledger problem and exits 1 when there is one (R12).
import path from 'node:path';
import { LEDGER_BASELINE } from './ledgerBaseline.ts';
import { runLedgerCheck } from './runLedgerCheck.ts';

const flag = process.argv.indexOf('--base');
const base = flag < 0 ? LEDGER_BASELINE : (process.argv[flag + 1] ?? '');
const result = runLedgerCheck({ repoRoot: path.resolve(import.meta.dirname, '../..'), base });
for (const problem of result.problems) console.error(problem);
console.log(`rows awaiting own check: ${result.awaitingOwnCheck}, awaiting Sonnet review: ${result.awaitingReview}`);
if (result.problems.length > 0) {
  console.error(`check:ledger failed: ${result.problems.length} problem(s)`);
  process.exit(1);
}
console.log('check:ledger passed');
