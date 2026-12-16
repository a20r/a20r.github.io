// Lets `node --test tests/` work on Node versions that run a directory
// argument as a module instead of searching it for test files.

import { readdirSync } from 'node:fs';

const dir = new URL('.', import.meta.url);
for (const file of readdirSync(dir).sort()) {
  if (file.endsWith('.test.mjs')) await import(new URL(file, dir).href);
}
