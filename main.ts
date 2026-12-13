import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { extname, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, readGameTree } from './vendor/makefun-game.ts';

const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

interface ScreenshotReport {
  files: { name: string; bytes: number; warnings: string[] }[];
}

function validateScreenshots(shotsDir: string): ScreenshotReport {
  const report: ScreenshotReport = { files: [] };
  if (!existsSync(shotsDir)) return report;
  const entries = readdirSync(shotsDir, { withFileTypes: true })
    .filter((e) => e.isFile() && !e.name.startsWith('.'))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  for (const entry of entries) {
    const size = lstatSync(join(shotsDir, entry.name)).size;
    const ext = extname(entry.name).toLowerCase();
    const warnings: string[] = [];
    if (ext !== '.png' && ext !== '.jpg') {
      warnings.push(`extension "${ext || '(none)'}" is not .png or .jpg`);
    }
    if (size > CAPS.screenshots.max_bytes) {
      warnings.push(`size ${size} bytes exceeds ${CAPS.screenshots.max_bytes} byte cap`);
    }
    report.files.push({ name: entry.name, bytes: size, warnings });
  }
  return report;
}

function printScreenshotSummary(report: ScreenshotReport): void {
  if (report.files.length === 0) {
    console.log('Screenshots: 0 files in screenshots/ (none found yet).');
    return;
  }
  console.log(`Screenshots (${report.files.length} file(s)):`);
  for (const f of report.files) {
    const warnSuffix = f.warnings.length > 0 ? ` [WARNING: ${f.warnings.join('; ')}]` : ' [OK]';
    console.log(`  - ${f.name}: ${f.bytes} bytes${warnSuffix}`);
  }
}

function copyDirectoryRecursive(srcDir: string, dstDir: string): void {
  mkdirSync(dstDir, { recursive: true });
  const entries = readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = join(srcDir, entry.name);
    const dstPath = join(dstDir, entry.name);
    const info = lstatSync(srcPath);
    if (info.isDirectory()) {
      copyDirectoryRecursive(srcPath, dstPath);
    } else if (info.isFile()) {
      copyFileSync(srcPath, dstPath);
    }
  }
}

function main(): void {
  const entryDir = dirname(fileURLToPath(import.meta.url));
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(outDir, { recursive: true });

  const srcGame = join(entryDir, 'game');
  const dstGame = join(outDir, 'game');
  rmSync(dstGame, { recursive: true, force: true });
  if (existsSync(srcGame)) {
    copyDirectoryRecursive(srcGame, dstGame);
  }

  const srcShots = join(entryDir, 'screenshots');
  const dstShots = join(outDir, 'screenshots');
  rmSync(dstShots, { recursive: true, force: true });
  if (existsSync(srcShots)) {
    copyDirectoryRecursive(srcShots, dstShots);
  } else {
    mkdirSync(dstShots, { recursive: true });
  }

  const shotReport = validateScreenshots(dstShots);

  try {
    const dossierBytes = buildDossier(outDir, CAPS);
    const dossierPath = join(outDir, 'dossier.json');
    writeFileSync(dossierPath, dossierBytes);

    const tree = readGameTree(dstGame, CAPS);
    console.log(
      `Entry packaged to ${outDir}: ${tree.files.length} game file(s) (${tree.totalBytes} bytes), dossier.json (${dossierBytes.length} bytes).`,
    );
    printScreenshotSummary(shotReport);
  } catch (err) {
    printScreenshotSummary(shotReport);
    if (err instanceof DossierError) {
      const limitNote = err.limit ? ` [limit: ${err.limit}]` : '';
      console.error(`Dossier refused${limitNote}: ${err.message}`);
      process.exitCode = 1;
      return;
    }
    throw err;
  }
}

main();
