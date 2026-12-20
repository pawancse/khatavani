/**
 * Copies ADR markdown files from docs/adr/ at the repo root into
 * apps/docs/docs/adr/ so Docusaurus can include them in the site.
 * Runs automatically before `docusaurus build` and `docusaurus start`
 * via the "prebuild" and "predev" npm hooks.
 */
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, '..', '..', '..');
const adrSource = join(repoRoot, 'docs', 'adr');
const adrDest = join(__dirname, '..', 'docs', 'adr');

mkdirSync(adrDest, { recursive: true });

const files = readdirSync(adrSource).filter(
  (f) => f.endsWith('.md') && f !== '.gitkeep',
);

for (const file of files) {
  copyFileSync(join(adrSource, file), join(adrDest, file));
}

process.stdout.write(`Copied ${files.length} ADR(s) to docs/adr/\n`);
