import { describe, expect, it, vi } from 'vitest';
import { toSongWriteError } from '@dancedance/sync-core';
import { MusicSourceRegistry } from './music-source-registry';
import { NodeSongsFolder } from './node-songs-folder';

let realSongsFolderPath = '';

// A disk that is full can't be made in a test, so the file system says it is one.
vi.mock('node:fs/promises', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:fs/promises')>()),
  lstat: () => Promise.reject(new Error('missing')),
  mkdir: () => Promise.resolve(),
  writeFile: () => Promise.reject(Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' })),
  realpath: () => (realSongsFolderPath === '' ? Promise.reject(new Error('gone')) : Promise.resolve(realSongsFolderPath)),
}));

async function getFullDiskMessage(): Promise<string> {
  const songsFolder = new NodeSongsFolder({ rootFolder: '/songs', musicSources: new MusicSourceRegistry(), convertMusicToWav: () => Promise.resolve(new Uint8Array()) });
  const error: unknown = await songsFolder.writeText({ path: ['superstep', 'steps.ssc'], text: 'x' }).catch((caught: unknown) => caught);
  return toSongWriteError(error).message;
}

describe('a full disk', () => {
  it.each([
    ['a drive', 'd:\\Games\\Songs', 'Your disk is full. Free up space on D:, then try again.'],
    ['a network folder', '\\\\server\\music\\Songs', 'Your disk is full. Free up some space, then try again.'],
    ['a system without drive letters', '/home/player/Songs', 'Your disk is full. Free up some space, then try again.'],
  ])('is named by the real place of the Songs folder, for %s', async (_name, folderPath, message) => {
    realSongsFolderPath = folderPath;
    expect(await getFullDiskMessage()).toBe(message);
  });
});
