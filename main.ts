// make.fun entry program: copies game/ and screenshots/ into /output and writes
// /output/dossier.json using make.fun's vendored buildDossier (Node 22 stdlib only).
import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

// The grader runs `node /bot/main.ts` with cwd=/, so resolve paths relative to this file.
const root = dirname(fileURLToPath(import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function assertRequiredDir(name) {
  const dir = join(root, name);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    throw new Error(`Missing required directory: ${dir}`);
  }
  return dir;
}

const gameSrc = assertRequiredDir('game');
const shotSrc = assertRequiredDir('screenshots');
const shotFiles = readdirSync(shotSrc).filter((f) => !f.startsWith('.')).sort();
if (shotFiles.length < 3 || shotFiles.length > CAPS.screenshots.max) {
  throw new Error(`Expected 3 to ${CAPS.screenshots.max} screenshots, found ${shotFiles.length}`);
}

mkdirSync(out, { recursive: true });
cpSync(gameSrc, join(out, 'game'), { recursive: true });
cpSync(shotSrc, join(out, 'screenshots'), { recursive: true });

const dossierBytes = buildDossier(out, CAPS);
const dossierPath = join(out, 'dossier.json');
writeFileSync(dossierPath, dossierBytes);
const gameFiles = readdirSync(join(out, 'game')).sort();
console.log(
  `BotArena dossier ready: ${dossierPath} (${dossierBytes.length} bytes, ${shotFiles.length} shots: ${shotFiles.join(', ')}, game entries: ${gameFiles.join(', ')})`,
);
