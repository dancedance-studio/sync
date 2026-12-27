import { describe, expect, it, vi } from 'vitest';
import { SongsFolderError } from '../songs-folder/songs-folder';
import type { SongsPath } from '../songs-folder/songs-path';
import { NIGHT_DRIVE, PretendGame } from './testing/pretend-game';

const SONG_FOLDER = ['superstep', 'Night Drive'];
const STEPS = [...SONG_FOLDER, 'Night Drive.ssc'];
const BANNER = [...SONG_FOLDER, 'banner.png'];
const OLD_BANNER = new Uint8Array([137, 80, 78, 71, 1, 1, 1, 1]);
const NEW_BANNER = new Uint8Array([137, 80, 78, 71, 2, 2, 2, 2]);
const BACKGROUND = new Uint8Array([137, 80, 78, 71, 3, 3, 3, 3]);
const OLD_FILE_NAMES = ['.dancedance.json', 'banner.png', 'music.ogg', 'Night Drive.ssc'];
const NEW_FILE_NAMES = ['.dancedance.json', 'background.png', 'banner.png', 'music.ogg', 'Night Drive.ssc'];
const NEW_NIGHT_DRIVE = { ...NIGHT_DRIVE, chartVersion: 'v2' };

/** A song in the game whose second version has another banner, and a background that the first one didn't have. */
async function buildGameWithNightDrive(): Promise<PretendGame> {
  const game = new PretendGame();
  const { library } = game;
  const fetchSongFiles = library.fetchSongFiles.bind(library);
  library.fetchSongFiles = async (options) => {
    const isNew = options.chartVersion === 'v2';
    const banner = { fileName: 'banner.png', bytes: isNew ? NEW_BANNER : OLD_BANNER };
    return { ...(await fetchSongFiles(options)), images: isNew ? [banner, { fileName: 'background.png', bytes: BACKGROUND }] : [banner] };
  };
  library.songs = [NIGHT_DRIVE];
  await game.sync();
  return game;
}

/** A disk with room for a few more files. One more is written halfway, and a removed file makes room for another. */
function fillDisk({ game, freeFileCount }: { game: PretendGame; freeFileCount: number }): void {
  const { songsFolder } = game;
  const [writeBytes, writeText, removeFile] = [songsFolder.writeBytes.bind(songsFolder), songsFolder.writeText.bind(songsFolder), songsFolder.removeFile.bind(songsFolder)];
  const cutOffNames = new Set<string>();
  let openFileCount = freeFileCount;
  const write = async ({ path, writePart, writeAll }: { path: SongsPath; writePart: () => Promise<void>; writeAll: () => Promise<void> }): Promise<void> => {
    if (openFileCount > 0) {
      openFileCount -= 1;
      return writeAll();
    }
    cutOffNames.add(path.join('/'));
    await writePart();
    throw new SongsFolderError({ failure: 'disk-full', message: 'full' });
  };
  Object.assign(songsFolder, {
    writeBytes: ({ path, bytes }: { path: SongsPath; bytes: Uint8Array }) => write({ path, writePart: () => writeBytes({ path, bytes: bytes.slice(0, 4) }), writeAll: () => writeBytes({ path, bytes }) }),
    writeText: ({ path, text }: { path: SongsPath; text: string }) => write({ path, writePart: () => writeText({ path, text: text.slice(0, 9) }), writeAll: () => writeText({ path, text }) }),
    removeFile: async (path: SongsPath) => {
      const isThere = (await songsFolder.listEntries(path.slice(0, -1))).some((entry) => entry.name === path.at(-1));
      if (isThere && !cutOffNames.delete(path.join('/'))) openFileCount += 1;
      await removeFile(path);
    },
  });
}

/** The browser can't rename a file: the website copies it and removes the first one. It also can't compare a file cheaply. */
function behaveLikeTheBrowser({ songsFolder }: PretendGame): void {
  const rename = songsFolder.rename.bind(songsFolder);
  Object.assign(songsFolder, {
    hasSameBytes: undefined,
    rename: async ({ from, to }: { from: SongsPath; to: SongsPath }) => {
      const bytes = songsFolder.readBytes(from);
      if (!bytes) return rename({ from, to });
      expect(songsFolder.readBytes(to)).toBeNull();
      await songsFolder.writeBytes({ path: to, bytes });
      await songsFolder.removeFile(from);
    },
  });
}

/**
 * A sync whose program ends just before its change number `changeCount + 1` to a picture; a write then ends halfway.
 * Says whether the sync got that far.
 */
async function syncUntilPictureChange({ game, changeCount }: { game: PretendGame; changeCount: number }): Promise<'cut-off' | 'finished'> {
  const { songsFolder } = game;
  const [writeBytes, rename, removeFile] = [songsFolder.writeBytes.bind(songsFolder), songsFolder.rename.bind(songsFolder), songsFolder.removeFile.bind(songsFolder)];
  let openChangeCount = changeCount;
  let cutOff: () => void = () => undefined;
  const wasCutOff = new Promise<'cut-off'>((resolve) => { cutOff = () => { resolve('cut-off'); }; });
  const isPicture = (path: SongsPath): boolean => path.at(-1)?.includes('.png') === true;
  const passOrStop = async ({ path, onStop }: { path: SongsPath; onStop?: () => Promise<void> }): Promise<void> => {
    if (!isPicture(path)) return;
    openChangeCount -= 1;
    if (openChangeCount >= 0) return;
    await onStop?.();
    Object.assign(songsFolder, { writeBytes, rename, removeFile });
    cutOff();
    await new Promise(() => undefined);
  };
  songsFolder.writeBytes = async ({ path, bytes }) => {
    await passOrStop({ path, onStop: () => writeBytes({ path, bytes: bytes.slice(0, 4) }) });
    await writeBytes({ path, bytes });
  };
  songsFolder.rename = async (options) => {
    await passOrStop({ path: options.from });
    await rename(options);
  };
  songsFolder.removeFile = async (path) => {
    await passOrStop({ path });
    await removeFile(path);
  };
  const result = await Promise.race([wasCutOff, game.sync().then(() => 'finished' as const)]);
  Object.assign(songsFolder, { writeBytes, rename, removeFile });
  return result;
}

/** Runs `check` on a fresh game for every moment at which an update can be cut off while it changes the pictures. */
async function checkEveryCutOff({ isBrowser = false, check }: { isBrowser?: boolean; check: (game: PretendGame) => Promise<void> }): Promise<void> {
  for (let changeCount = 0; ; changeCount += 1) {
    const game = await buildGameWithNightDrive();
    if (isBrowser) behaveLikeTheBrowser(game);
    game.library.songs = [NEW_NIGHT_DRIVE];
    if ((await syncUntilPictureChange({ game, changeCount })) === 'finished') {
      expect(changeCount).toBeGreaterThan(5);
      return;
    }
    await check(game);
  }
}

describe('an update on a full disk', () => {
  it.each([['the app', false], ['the browser', true]])('leaves whole pictures and the old steps, and nothing beside them, however much still fits, in %s', async (_name, isBrowser) => {
    for (let freeFileCount = 0; ; freeFileCount += 1) {
      const game = await buildGameWithNightDrive();
      const oldSteps = await game.songsFolder.readText(STEPS);
      game.library.songs = [NEW_NIGHT_DRIVE];
      fillDisk({ game, freeFileCount });
      if (isBrowser) behaveLikeTheBrowser(game);
      const { events } = await game.sync();
      const banner = game.songsFolder.readBytes(BANNER);
      const fileNames = await game.listFolder(SONG_FOLDER);
      if (events[0]?.kind === 'updated') {
        expect(freeFileCount).toBeGreaterThan(1);
        return;
      }
      expect(events).toMatchObject([{ kind: 'failed', failure: 'disk-full' }]);
      // The pictures come one after the other, so the first one may be the new one already; it is never a part of one.
      expect([OLD_BANNER, NEW_BANNER]).toContainEqual(banner);
      if (freeFileCount === 0) expect(banner).toEqual(OLD_BANNER);
      expect(await game.songsFolder.readText(STEPS)).toBe(oldSteps);
      expect([OLD_FILE_NAMES, NEW_FILE_NAMES]).toContainEqual(fileNames);
    }
  });

  it('puts the old picture back when the new one can’t take its place, also after a part of it was copied there', async () => {
    const game = await buildGameWithNightDrive();
    game.library.songs = [NEW_NIGHT_DRIVE];
    const { songsFolder } = game;
    const rename = songsFolder.rename.bind(songsFolder);
    songsFolder.rename = async (options) => {
      if (options.to.at(-1) !== 'banner.png') return rename(options);
      songsFolder.rename = rename;
      await songsFolder.writeBytes({ path: BANNER, bytes: NEW_BANNER.slice(0, 4) });
      throw new SongsFolderError({ failure: 'disk-full', message: 'full' });
    };
    expect((await game.sync()).events).toMatchObject([{ kind: 'failed', failure: 'disk-full' }]);
    expect(songsFolder.readBytes(BANNER)).toEqual(OLD_BANNER);
    expect(await game.listFolder(SONG_FOLDER)).toEqual(OLD_FILE_NAMES);
  });
});

describe('an update that was cut off while it changed the pictures', () => {
  it('is finished by the next sync, with the new pictures and nothing beside them', async () => {
    await checkEveryCutOff({ check: async (game) => {
      const outcome = await game.sync();
      expect(outcome.finalPlan.songPlans.map((songPlan) => songPlan.status)).toEqual(['synced']);
      expect([game.songsFolder.readBytes(BANNER), game.songsFolder.readBytes([...SONG_FOLDER, 'background.png'])]).toEqual([NEW_BANNER, BACKGROUND]);
      expect(await game.listFolder(SONG_FOLDER)).toEqual(NEW_FILE_NAMES);
    } });
  });

  it('is finished by the next sync in the browser too, where nobody knows that it is the only one', async () => {
    await checkEveryCutOff({ isBrowser: true, check: async (game) => {
      const outcome = await game.sync({ isOnlySync: false });
      expect(outcome.finalPlan.songPlans.map((songPlan) => songPlan.status)).toEqual(['synced']);
      expect(game.songsFolder.readBytes(BANNER)).toEqual(NEW_BANNER);
      expect(await game.listFolder(SONG_FOLDER)).toEqual(NEW_FILE_NAMES);
    } });
  });

  it('leaves whole pictures and nothing beside them when the player edited the steps since, and never updates those', async () => {
    await checkEveryCutOff({ check: async (game) => {
      await game.songsFolder.writeText({ path: STEPS, text: 'the player’s own steps' });
      const outcome = await game.sync();
      expect(outcome.finalPlan.songPlans.map((songPlan) => songPlan.status)).toEqual(['you-edited-this']);
      expect([OLD_BANNER, NEW_BANNER]).toContainEqual(game.songsFolder.readBytes(BANNER));
      expect([OLD_FILE_NAMES, NEW_FILE_NAMES]).toContainEqual(await game.listFolder(SONG_FOLDER));
    } });
  });
});

describe('a new song', () => {
  it('gets its pictures straight away, because its folder is still hidden', async () => {
    const game = new PretendGame();
    const rename = vi.spyOn(game.songsFolder, 'rename');
    game.library.songs = [NIGHT_DRIVE];
    await game.sync();
    expect(rename).toHaveBeenCalledTimes(1);
  });
});
