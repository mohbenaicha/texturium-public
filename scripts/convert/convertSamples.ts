import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { unzipSync } from 'fflate';
import { convertBlenderExport } from '../../src/materialgen/samples/convertBlenderExport';

// Materialgen/default-projects R1, R10: turns each Blender export zip in data/default-materials into a project zip in data/default-projects.
// Thin on purpose: the conversion is `convertBlenderExport`, tested on its own.

const root = resolve(import.meta.dirname, '../../src/materialgen/data');
const sources = join(root, 'default-materials');
const outputs = join(root, 'default-projects');

async function main(): Promise<void> {
  mkdirSync(outputs, { recursive: true });
  const failed: string[] = [];
  for (const file of readdirSync(sources).filter((name) => name.toLowerCase().endsWith('.zip'))) {
    const converted = await convertBlenderExport(unzipSync(new Uint8Array(readFileSync(join(sources, file)))));
    if (!converted.ok) {
      failed.push(`${file}: ${converted.message}`);
      continue;
    }
    writeFileSync(join(outputs, file), converted.zip);
    console.log(`${file} -> default-projects/${file} (${(converted.zip.byteLength / 1024).toFixed(0)} KB)`);
  }
  for (const line of failed) console.error(`FAILED ${line}`);
  if (failed.length > 0) process.exitCode = 1;
}

void main();
