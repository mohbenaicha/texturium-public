import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { KeyVault } from '../../src/keys/KeyVault';
import { exportProjectZip } from '../../src/projects/zip/exportProjectZip';
import { collectingSink, storeWithFullProject } from '../projects/zip/zipFixtures';
import { createMemoryVaultStorage } from './memoryVaultStorage';

const SECRET = 'AIzaSy-distinctive-secret-key-0123456789';
const PASSWORD = 'correct horse battery';

const toBase64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const latin1 = (bytes: Uint8Array): string => Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
const SECRET_BASE64 = toBase64(new TextEncoder().encode(SECRET));
// The key as text, as base64 text, or inside bytes that are themselves base64-encoded.
const holdsKey = (bytes: Uint8Array): boolean => [latin1(bytes), toBase64(bytes)].some((text) => text.includes(SECRET) || text.includes(SECRET_BASE64));

function bytesOf(value: unknown, into: Uint8Array[] = []): Uint8Array[] {
  if (value instanceof Uint8Array) into.push(value);
  else if (value instanceof ArrayBuffer) into.push(new Uint8Array(value));
  else if (value !== null && typeof value === 'object') for (const inner of Object.values(value)) bytesOf(inner, into);
  return into;
}

async function vaultWithKey() {
  const storage = createMemoryVaultStorage();
  const vault = new KeyVault({ storage, requestPassword: async () => ({ password: PASSWORD, confirm: PASSWORD }), kdfIterations: 1000, channel: null });
  const saved = await vault.setKey('gemini', SECRET);
  if (!saved.ok) throw new Error('setKey failed');
  return { vault, storage };
}

describe('stored keys', () => {
  it('api-keys R4 the scan itself finds a key written as text or as base64', () => {
    expect(holdsKey(new TextEncoder().encode(`xx${SECRET}yy`))).toBe(true);
    expect(holdsKey(new TextEncoder().encode(toBase64(new TextEncoder().encode(SECRET))))).toBe(true);
    expect(holdsKey(new TextEncoder().encode('no secrets here'))).toBe(false);
  });

  it('api-keys R4 the stored vault record holds no key text, as characters, bytes or base64', async () => {
    const { storage } = await vaultWithKey();
    const record = storage.peek();
    expect(record).not.toBeNull();
    expect(JSON.stringify(record, (_name, value: unknown) => (value instanceof Uint8Array ? Array.from(value) : value))).not.toContain(SECRET);
    for (const bytes of bytesOf(record)) expect(holdsKey(bytes)).toBe(false);
    expect(record?.keys.gemini?.hint).toBe(SECRET.slice(-4)); // only the last 4 characters are readable
  });

  it('api-keys R4 a full project export holds no key text in any entry, nor in the zip itself', async () => {
    await vaultWithKey();
    const { store, projectId } = await storeWithFullProject();
    const out = collectingSink();
    expect((await exportProjectZip(store, projectId, out.sink)).ok).toBe(true);
    const zip = out.bytes();
    expect(holdsKey(zip)).toBe(false);
    for (const [name, bytes] of Object.entries(unzipSync(zip))) expect(holdsKey(bytes), name).toBe(false);
  });
});
