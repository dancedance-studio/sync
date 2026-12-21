import { Buffer } from 'node:buffer';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { copyWindowIcons } from './copy-window-icons.mjs';
import { buildBitmapPicture, buildIcoFile, readIcoPictures } from './ico-file.mjs';

const appFolder = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const buildFolder = path.join(appFolder, 'build');
const BITMAP_HEADER_LENGTH = 40;

let temporaryFolder = null;

afterEach(async () => {
  if (temporaryFolder) await rm(temporaryFolder, { recursive: true, force: true });
  temporaryFolder = null;
});

describe('the app icon', () => {
  it('has the seven sizes Windows asks for, the big one as a PNG', async () => {
    const pictures = readIcoPictures(await readFile(path.join(buildFolder, 'icon.ico')));
    expect(pictures.map(({ size, format }) => [size, format])).toEqual([[16, 'bitmap'], [24, 'bitmap'], [32, 'bitmap'], [48, 'bitmap'], [64, 'bitmap'], [128, 'bitmap'], [256, 'png']]);
  });

  it('is see-through in the corner and solid in the middle at every bitmap size', async () => {
    const pictures = readIcoPictures(await readFile(path.join(buildFolder, 'icon.ico')));
    for (const { size, bytes } of pictures.filter(({ format }) => format === 'bitmap')) {
      const getAlpha = ({ x, y }) => bytes[BITMAP_HEADER_LENGTH + ((size - 1 - y) * size + x) * 4 + 3];
      expect(getAlpha({ x: 0, y: 0 })).toBe(0);
      expect(getAlpha({ x: size / 2, y: size / 2 })).toBe(255);
    }
  });

  it('is the same picture in icon.png as the biggest one in the .ico', async () => {
    const pictures = readIcoPictures(await readFile(path.join(buildFolder, 'icon.ico')));
    expect((await readFile(path.join(buildFolder, 'icon.png'))).equals(pictures.at(-1).bytes)).toBe(true);
  });

  it('goes into dist/, the only folder that is packed, in both formats', async () => {
    temporaryFolder = await mkdtemp(path.join(os.tmpdir(), 'sync-icon-'));
    const distFolder = path.join(temporaryFolder, 'dist');
    await copyWindowIcons({ appFolder, distFolder });
    for (const fileName of ['icon.ico', 'icon.png']) {
      expect((await readFile(path.join(distFolder, fileName))).equals(await readFile(path.join(buildFolder, fileName)))).toBe(true);
    }
  });
});

describe('an .ico file', () => {
  it('stores a classic picture as BGRA rows from the bottom up, and masks what is see-through', () => {
    const red = [255, 0, 0, 255];
    const blue = [0, 0, 255, 255];
    const clear = [0, 0, 0, 0];
    const bytes = buildBitmapPicture({ size: 2, rgbaPixels: Buffer.from([...red, ...clear, ...blue, ...blue]) });
    const [picture] = readIcoPictures(buildIcoFile([{ size: 2, bytes }]));
    expect(picture.size).toBe(2);
    expect([...picture.bytes.subarray(BITMAP_HEADER_LENGTH)]).toEqual([255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 255, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0b0100_0000, 0, 0, 0]);
  });
});
