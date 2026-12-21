// Makes build/icon.ico (the installer, the program file, the shortcuts and the window on Windows) and build/icon.png
// (the window on other systems) from build/icon.svg. Electron draws them, so no image package is needed.
// Usage: node make-icons.mjs [Electron program]   (or set ELECTRON_PROGRAM; without either, this repo's own Electron)
import { spawnSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBitmapPicture, buildIcoFile, readIcoPictures } from './ico-file.mjs';

/** Classic bitmaps, which every Windows tool reads; only the 256 picture is a PNG, as Windows itself does it. */
const BITMAP_SIZES = [16, 24, 32, 48, 64, 128];
const PNG_SIZE = 256;

const scriptsFolder = path.dirname(fileURLToPath(import.meta.url));
const buildFolder = path.join(path.dirname(scriptsFolder), 'build');

function getElectronProgram() {
  return process.argv[2] ?? process.env.ELECTRON_PROGRAM ?? createRequire(import.meta.url)('electron');
}

async function drawPictures() {
  const temporaryFolder = await mkdtemp(path.join(os.tmpdir(), 'sync-icons-'));
  try {
    const outputPath = path.join(temporaryFolder, 'pictures.json');
    // Electron's own data goes into the temporary folder too, never into a real app's folder.
    const userDataFolder = path.join(temporaryFolder, 'user-data');
    const environment = { ...process.env };
    // Set by some editors' terminals; Electron would then run as plain Node, with no renderer.
    delete environment.ELECTRON_RUN_AS_NODE;
    const { status, error } = spawnSync(
      getElectronProgram(),
      [`--user-data-dir=${userDataFolder}`, path.join(scriptsFolder, 'draw-icons-in-electron.mjs'), path.join(buildFolder, 'icon.svg'), outputPath, userDataFolder, [...BITMAP_SIZES, PNG_SIZE].join(',')],
      { stdio: 'inherit', env: environment, timeout: 60_000 },
    );
    if (error) throw error;
    if (status !== 0) throw new Error(`Electron could not draw the icons (exit code ${String(status)}).`);
    return JSON.parse(await readFile(outputPath, 'utf8'));
  } finally {
    await rm(temporaryFolder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

const drawnPictures = await drawPictures();
const pngFile = Buffer.from(drawnPictures.find(({ size }) => size === PNG_SIZE).pngBase64, 'base64');
const pictures = drawnPictures.map(({ size, rgbaBase64 }) => ({
  size,
  bytes: size === PNG_SIZE ? pngFile : buildBitmapPicture({ size, rgbaPixels: Buffer.from(rgbaBase64, 'base64') }),
}));
const icoFile = buildIcoFile(pictures);
await writeFile(path.join(buildFolder, 'icon.ico'), icoFile);
await writeFile(path.join(buildFolder, 'icon.png'), pngFile);
console.log(`icon.ico: ${readIcoPictures(icoFile).map(({ size, format }) => `${String(size)} (${format})`).join(', ')}. icon.png: ${String(PNG_SIZE)}.`);
