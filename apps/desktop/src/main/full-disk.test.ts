import { describe, expect, it, vi } from 'vitest';
import { toSongWriteError } from '@dancedance/sync-core';
import { JsonFileStore } from './json-file-store';
import { MusicSourceRegistry } from './music-source-registry';
import { NodeSongsFolder } from './node-songs-folder';

/** Of the Songs folder, or of the one with Sync's own files. */
let realFolderPath = '';

// A disk that is full can't be made in a test, so the file system says it is one.
vi.mock('node:fs/promises', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:fs/promises')>()),
  lstat: () => Promise.reject(new Error('missing')),
  mkdir: () => Promise.resolve(),
  writeFile: () => Promise.reject(Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' })),
  realpath: () => (realFolderPath === '' ? Promise.reject(new Error('gone')) : Promise.resolve(realFolderPath)),
}));

async function getFullDiskMessage(): Promise<string> {
  const songsFolder = new NodeSongsFolder({ rootFolder: '/songs', musicSources: new MusicSourceRegistry(), convertMusicToWav: () => Promise.resolve(new Uint8Array()) });
  const error: unknown = await songsFolder.writeText({ path: ['superstep', 'steps.ssc'], text: 'x' }).catch((caught: unknown) => caught);
  return toSongWriteError(error).message;
}

async function getFullDiskMessageOfOwnFile(): Promise<string> {
  const store = new JsonFileStore({ filePath: '/data/settings.json', buildDefault: () => ({}), parse: () => ({}) });
  const error: unknown = await store.save({}).catch((caught: unknown) => caught);
  return toSongWriteError(error).message;
}

describe('a full disk', () => {
  it.each([
    ['a drive', 'd:\\Games\\Songs', 'Your disk is full. Free up space on D:, then try again.'],
    ['a network folder', '\\\\server\\music\\Songs', 'Your disk is full. Free up some space, then try again.'],
    ['a system without drive letters', '/home/player/Songs', 'Your disk is full. Free up some space, then try again.'],
  ])('is named by the real place of the folder that couldn’t be written, for %s', async (_name, folderPath, message) => {
    realFolderPath = folderPath;
    expect(await getFullDiskMessage()).toBe(message);
    expect(await getFullDiskMessageOfOwnFile()).toBe(message);
  });
});
