import { describe, expect, it } from 'vitest';
import { SongsFolderError } from '../songs-folder/songs-folder';
import type { SongsPath } from '../songs-folder/songs-path';
import { buildPartyList, NIGHT_DRIVE, PretendGame } from './testing/pretend-game';

const SONG_FOLDER = ['superstep', 'Night Drive'];
const STEPS = [...SONG_FOLDER, 'Night Drive.ssc'];
const NEW_NIGHT_DRIVE = { ...NIGHT_DRIVE, chartVersion: 'v2' };

/**
 * A sync whose program ends at one moment: right before or after the first rename or file removal of `path`. It stops
 * there for good, so the folder and the saved record stay as that moment left them.
 */
function syncUntilCutOff({ game, moment, operation, path }: { game: PretendGame; moment: 'before' | 'after'; operation: 'rename' | 'removeFile'; path: SongsPath }): Promise<void> {
  const { songsFolder } = game;
  const rename = songsFolder.rename.bind(songsFolder);
  const removeFile = songsFolder.removeFile.bind(songsFolder);
  return new Promise((resolve) => {
    const cutOff = async (change: () => Promise<void>): Promise<void> => {
      if (moment === 'after') await change();
      Object.assign(songsFolder, { rename, removeFile });
      resolve();
      await new Promise(() => undefined);
    };
    const isThePath = (candidate: SongsPath): boolean => candidate.join('/') === path.join('/');
    if (operation === 'rename') songsFolder.rename = (options) => (isThePath(options.to) ? cutOff(() => rename(options)) : rename(options));
    if (operation === 'removeFile') songsFolder.removeFile = (candidate) => (isThePath(candidate) ? cutOff(() => removeFile(candidate)) : removeFile(candidate));
    void game.sync();
  });
}

async function buildGameWithNightDrive(): Promise<PretendGame> {
  const game = new PretendGame();
  game.library.songs = [NIGHT_DRIVE];
  await game.sync();
  return game;
}

describe('a sync that was cut off while it added a song', () => {
  it('leaves a hidden folder that the next sync removes, before it adds the song to the same group', async () => {
    const game = new PretendGame();
    game.library.songs = [NIGHT_DRIVE];
    await syncUntilCutOff({ game, moment: 'before', operation: 'rename', path: SONG_FOLDER });
    expect(await game.listFolder(['superstep'])).toEqual(['.dancedance-new-id-1']);
    await game.sync();
    expect(await game.listFolder([])).toEqual(['superstep']);
    expect(await game.listFolder(['superstep'])).toEqual(['Night Drive']);
    expect(game.record.startedWrites).toBeUndefined();
  });

  it('doesn’t add a song again that was already in place', async () => {
    const game = new PretendGame();
    game.library.songs = [NIGHT_DRIVE];
    await syncUntilCutOff({ game, moment: 'after', operation: 'rename', path: SONG_FOLDER });
    const outcome = await game.sync();
    expect(outcome.events).toEqual([]);
    expect(outcome.finalPlan.songPlans.map((songPlan) => songPlan.status)).toEqual(['synced']);
    expect(await game.listFolder(['superstep'])).toEqual(['Night Drive']);
  });

  it('does the same for a copy in a party list’s folder', async () => {
    const game = new PretendGame();
    game.library.partyLists = [buildPartyList([NIGHT_DRIVE])];
    await syncUntilCutOff({ game, moment: 'after', operation: 'rename', path: ['Party - Friday', 'Night Drive'] });
    const outcome = await game.sync();
    expect(outcome.events).toEqual([]);
    expect(await game.listFolder([])).toEqual(['Party - Friday']);
    game.library.partyLists = [];
    await game.sync();
    expect(await game.listFolder([])).toEqual([]);
  });

  it('keeps edits the player made to that song since, and asks about them', async () => {
    const game = new PretendGame();
    game.library.songs = [NIGHT_DRIVE];
    await syncUntilCutOff({ game, moment: 'after', operation: 'rename', path: SONG_FOLDER });
    await game.songsFolder.writeText({ path: STEPS, text: 'the player’s own steps' });
    const outcome = await game.sync();
    expect(outcome.finalPlan.songPlans.map((songPlan) => songPlan.status)).toEqual(['you-edited-this']);
    expect(await game.songsFolder.readText(STEPS)).toBe('the player’s own steps');
  });
});

describe('a sync that was cut off while it updated a song', () => {
  it.each([
    ['the old steps were removed', 'after', 'removeFile'],
    ['the new steps were in place', 'after', 'rename'],
  ] as const)('is finished by the next one when %s, and the player is asked nothing', async (_moment, moment, operation) => {
    const game = await buildGameWithNightDrive();
    game.library.songs = [NEW_NIGHT_DRIVE];
    await syncUntilCutOff({ game, moment, operation, path: STEPS });
    const outcome = await game.sync();
    expect(outcome.finalPlan.songPlans.map((songPlan) => songPlan.status)).toEqual(['synced']);
    expect(await game.songsFolder.readText(STEPS)).toContain('#VERSIONTAG:v2;');
    expect(await game.listFolder(SONG_FOLDER)).toEqual(['.dancedance.json', 'banner.png', 'music.ogg', 'Night Drive.ssc']);
  });

  it('keeps the only steps when they can’t get their name at once, and names them at the sync after that', async () => {
    const game = await buildGameWithNightDrive();
    game.library.songs = [NEW_NIGHT_DRIVE];
    await syncUntilCutOff({ game, moment: 'after', operation: 'removeFile', path: STEPS });
    const { songsFolder } = game;
    const rename = songsFolder.rename.bind(songsFolder);
    songsFolder.rename = () => {
      songsFolder.rename = rename;
      return Promise.reject(new SongsFolderError({ failure: 'locked', message: 'in use' }));
    };
    await game.sync();
    expect(await songsFolder.readText([...SONG_FOLDER, 'Night Drive.ssc.dancedance-new'])).toContain('#VERSIONTAG:v2;');
    const outcome = await game.sync();
    expect(outcome.finalPlan.songPlans.map((songPlan) => songPlan.status)).toEqual(['synced']);
    expect(await songsFolder.readText(STEPS)).toContain('#VERSIONTAG:v2;');
    expect(await game.listFolder(SONG_FOLDER)).toEqual(['.dancedance.json', 'banner.png', 'music.ogg', 'Night Drive.ssc']);
    expect(game.record.startedWrites).toBeUndefined();
  });

  it('never overwrites steps the player put there since', async () => {
    const game = await buildGameWithNightDrive();
    game.library.songs = [NEW_NIGHT_DRIVE];
    await syncUntilCutOff({ game, moment: 'after', operation: 'removeFile', path: STEPS });
    await game.songsFolder.writeText({ path: STEPS, text: 'the player’s own steps' });
    const outcome = await game.sync();
    expect(outcome.finalPlan.songPlans.map((songPlan) => songPlan.status)).toEqual(['you-edited-this']);
    expect(await game.songsFolder.readText(STEPS)).toBe('the player’s own steps');
  });
});

describe('a sync that was cut off while it moved a song', () => {
  it('leaves one copy, at its new place', async () => {
    const game = new PretendGame();
    game.library.partyLists = [buildPartyList([NIGHT_DRIVE])];
    await game.sync();
    game.library.partyLists = [{ ...buildPartyList([NIGHT_DRIVE]), name: 'Saturday', gameFolderName: 'Party - Saturday' }];
    await syncUntilCutOff({ game, moment: 'after', operation: 'rename', path: ['Party - Saturday', 'Night Drive'] });
    expect((await game.sync()).events).toEqual([]);
    expect(await game.listFolder(['Party - Saturday'])).toEqual(['Night Drive']);
  });
});

describe('hidden folders Sync leaves alone', () => {
  it('are those it has no note about, whatever their name', async () => {
    const game = await buildGameWithNightDrive();
    await game.songsFolder.writeText({ path: ['superstep', '.dancedance-new-someone', 'their.ssc'], text: 'not from this record' });
    await game.sync();
    expect(await game.songsFolder.readText(['superstep', '.dancedance-new-someone', 'their.ssc'])).toBe('not from this record');
  });

  it('are all of them while another sync could be writing one, until it is certain that none is', async () => {
    const game = new PretendGame();
    game.library.songs = [NIGHT_DRIVE];
    await syncUntilCutOff({ game, moment: 'before', operation: 'rename', path: SONG_FOLDER });
    await game.sync({ isOnlySync: false });
    expect(await game.listFolder(['superstep'])).toEqual(['.dancedance-new-id-1', 'Night Drive']);
    await game.sync();
    expect(await game.listFolder(['superstep'])).toEqual(['Night Drive']);
  });

  it('are those another program holds open, until a later sync can remove them', async () => {
    const game = new PretendGame();
    game.library.songs = [NIGHT_DRIVE];
    const { songsFolder } = game;
    const [rename, removeFolder] = [songsFolder.rename.bind(songsFolder), songsFolder.removeFolder.bind(songsFolder)];
    const refuse = (): Promise<never> => Promise.reject(new SongsFolderError({ failure: 'locked', message: 'in use' }));
    Object.assign(songsFolder, { rename: refuse, removeFolder: refuse });
    expect((await game.sync()).events.map((event) => event.kind)).toEqual(['failed']);
    songsFolder.rename = rename;
    await game.sync();
    expect(await game.listFolder(['superstep'])).toEqual(['.dancedance-new-id-1', 'Night Drive']);
    songsFolder.removeFolder = removeFolder;
    await game.sync();
    expect(await game.listFolder(['superstep'])).toEqual(['Night Drive']);
  });
});
