// make.fun entry program: copies game/ and screenshots/ into the output dir and
// writes /output/dossier.json with make.fun's vendored buildDossier. Runs under
// Node 22 with the standard library only (no build, no install).
import { mkdirSync, cpSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

// The grader runs `node /bot/main.ts` with cwd=/, so resolve repository paths from
// this file's own location, never from cwd.
const self = fileURLToPath(import.meta.url);
const root = self.slice(0, self.lastIndexOf('/'));

const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const caps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

mkdirSync(out, { recursive: true });
cpSync(join(root, 'game'), join(out, 'game'), { recursive: true });
cpSync(join(root, 'screenshots'), join(out, 'screenshots'), { recursive: true });
const bytes = buildDossier(out, caps);
writeFileSync(join(out, 'dossier.json'), bytes);
console.log('dossier:', join(out, 'dossier.json'), bytes.length, 'bytes');
