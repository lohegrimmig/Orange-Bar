import { pathToFileURL } from 'node:url';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const testsDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(testsDir, '..', '..');

/** Lädt ein Repo-Modul mit frischem Env (umgeht ESM-Import-Cache zwischen Testdateien). */
export function freshImport(moduleRelPath) {
  const href = pathToFileURL(join(repoRoot, moduleRelPath)).href;
  return import(`${href}?fresh=${Date.now()}-${Math.random()}`);
}