// Ledger markdown to its function rows (tooling/ledger-check, "Terms").
export interface LedgerRowRecord {
  ledger: string;
  key: string;
  requirement: string;
  time: string;
  space: string;
  test: string;
  fingerprint: string;
  ownCheck: string;
  sonnetReview: string;
}

const KEY_CELL = /^`([^`]+#[^`]+)`$/;

export function readLedgerRows(markdown: string, ledger: string): LedgerRowRecord[] {
  return markdown.split(/\r?\n/).flatMap((line) => {
    const cells = line
      .trim()
      .split(/(?<!\\)\|/)
      .slice(1, -1)
      .map((cell) => cell.replace(/\\\|/g, '|').trim());
    const key = KEY_CELL.exec(cells[0] ?? '')?.[1];
    if (!key) return [];
    const [, requirement = '', time = '', space = '', test = '', code = '', ownCheck = '', sonnetReview = ''] = cells;
    return [{ ledger, key, requirement, time, space, test, fingerprint: code.replaceAll('`', ''), ownCheck, sonnetReview }];
  });
}
