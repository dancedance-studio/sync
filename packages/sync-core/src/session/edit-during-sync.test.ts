import { describe, expect, it } from 'vitest';
import type { LibrarySongDetails } from '../dancedance-api/dancedance-api-types';
import { getChartHash } from '../ownership/chart-hash';
import { getOpenChoices } from '../planner/open-choices';
import type { PlayerChoices } from '../planner/sync-plan-types';
import type { SongsPath } from '../songs-folder/songs-path';
import { buildPartyList, HARBOR_LIGHTS, NIGHT_DRIVE, PretendGame } from './testing/pretend-game';
import type { SyncOutcome } from './run-sync';

const SONG_ID = NIGHT_DRIVE.librarySongId;
const STEPS = ['superstep', 'Night Drive', 'Night Drive.ssc'];
const PARTY_STEPS = ['Party - Friday', 'Night Drive', 'Night Drive.ssc'];
const NEW_NIGHT_DRIVE = { ...NIGHT_DRIVE, chartVersion: 'v2' };
/** A song that isn't in the game yet, so every sync first looks for its music. */
const NEW_SONG: LibrarySongDetails = { ...NIGHT_DRIVE, librarySongId: 'song_new', slug: 'new-song', title: 'New Song' };
const NO_CHOICES: PlayerChoices = { replaceEditedSongIds: new Set(), removeFromGameSongIds: new Set(), updateSongIds: new Set() };
const REPLACE: PlayerChoices = { ...NO_CHOICES, replaceEditedSongIds: new Set([SONG_ID]) };
const REMOVE: PlayerChoices = { ...NO_CHOICES, removeFromGameSongIds: new Set([SONG_ID]) };

async function buildGame({ songs = [NIGHT_DRIVE], partySongs }: { songs?: LibrarySongDetails[]; partySongs?: LibrarySongDetails[] } = {}): Promise<PretendGame> {
  const game = new PretendGame();
  game.library.songs = songs;
  if (partySongs) game.library.partyLists = [buildPartyList(partySongs)];
  await game.sync();
  return game;
}

/** A sync during which the player saves their own steps while it still looks for another song's music. */
function syncWithEditDuringSearch({ game, path = STEPS, text = 'the player’s newer edit' }: { game: PretendGame; path?: SongsPath; text?: string }): Promise<SyncOutcome> {
  return game.sync({ checkAudioSource: async ({ sourceId }) => {
    await game.songsFolder.writeText({ path, text });
    return { kind: 'matched', sourceId, shiftSeconds: 0 };
  } });
}

/** A sync during which the player saves their own steps while the new ones are being downloaded. */
function syncWithEditDuringDownload({ game, path = STEPS }: { game: PretendGame; path?: SongsPath }): Promise<SyncOutcome> {
  const { library } = game;
  const fetchSongFiles = library.fetchSongFiles.bind(library);
  library.fetchSongFiles = async (options) => {
    if (options.librarySongId === SONG_ID) await game.songsFolder.writeText({ path, text: 'the player’s newer edit' });
    return fetchSongFiles(options);
  };
  return game.sync();
}

function getStatuses(outcome: SyncOutcome): [string, string][] {
  return outcome.finalPlan.songPlans.map((songPlan) => [songPlan.librarySongId, songPlan.status]);
}

function getFailures(outcome: SyncOutcome): [string, string | undefined][] {
  return outcome.events.filter((event) => event.kind === 'failed').map((event) => [event.librarySongId, event.failure]);
}

describe('steps the player edits while a sync runs', () => {
  it('are not updated away when the edit comes before the write; the other songs go on', async () => {
    const game = await buildGame({ songs: [NIGHT_DRIVE, HARBOR_LIGHTS] });
    game.library.songs = [NEW_NIGHT_DRIVE, { ...HARBOR_LIGHTS, chartVersion: 'v2' }, NEW_SONG];
    const outcome = await syncWithEditDuringSearch({ game });
    expect(await game.songsFolder.readText(STEPS)).toBe('the player’s newer edit');
    expect(getFailures(outcome)).toEqual([[SONG_ID, 'not-ours']]);
    expect(getStatuses(outcome)).toEqual([[SONG_ID, 'you-edited-this'], [HARBOR_LIGHTS.librarySongId, 'synced'], ['song_new', 'synced']]);
    expect(await game.songsFolder.readText(['superstep', 'Harbor Lights', 'Harbor Lights.ssc'])).toContain('#VERSIONTAG:v2;');
  });

  it('are not updated away when the edit comes during the download, and nothing is left beside them', async () => {
    const game = await buildGame();
    game.library.songs = [NEW_NIGHT_DRIVE];
    const outcome = await syncWithEditDuringDownload({ game });
    expect(await game.songsFolder.readText(STEPS)).toBe('the player’s newer edit');
    expect(getFailures(outcome)).toEqual([[SONG_ID, 'not-ours']]);
    expect(await game.listFolder(STEPS.slice(0, 2))).toEqual(['.dancedance.json', 'banner.png', 'music.ogg', 'Night Drive.ssc']);
    await game.sync();
    expect(await game.songsFolder.readText(STEPS)).toBe('the player’s newer edit');
  });

  it('are not updated away when the edit comes in the last moment, while the new file is written beside them', async () => {
    const game = await buildGame();
    game.library.songs = [NEW_NIGHT_DRIVE];
    const { songsFolder } = game;
    const writeText = songsFolder.writeText.bind(songsFolder);
    songsFolder.writeText = async (options) => {
      await writeText(options);
      if (options.path.at(-1)?.endsWith('.dancedance-new')) await writeText({ path: STEPS, text: 'the player’s newer edit' });
    };
    await game.sync();
    songsFolder.writeText = writeText;
    expect(await songsFolder.readText(STEPS)).toBe('the player’s newer edit');
    expect(await game.listFolder(STEPS.slice(0, 2))).toEqual(['.dancedance.json', 'banner.png', 'music.ogg', 'Night Drive.ssc']);
  });

  it('are not removed when the player had pressed "Remove from game" before, and the row asks again', async () => {
    const game = await buildGame();
    game.library.songs = [NEW_SONG];
    game.choices = REMOVE;
    const outcome = await syncWithEditDuringSearch({ game });
    expect(await game.songsFolder.readText(STEPS)).toBe('the player’s newer edit');
    expect(getStatuses(outcome)).toContainEqual([SONG_ID, 'removed-from-library']);
    expect(getOpenChoices({ choices: REMOVE, finalPlan: outcome.finalPlan }).removeFromGameSongIds.size).toBe(0);
  });

  it('are not moved for a new layout until the next sync', async () => {
    const game = await buildGame();
    game.library.songs = [NIGHT_DRIVE, NEW_SONG];
    game.layout = 'by-genre';
    const outcome = await syncWithEditDuringSearch({ game });
    expect(await game.songsFolder.readText(STEPS)).toBe('the player’s newer edit');
    expect(getFailures(outcome)).toEqual([[SONG_ID, 'not-ours']]);
    await game.sync();
    expect(await game.songsFolder.readText(['Electronic', 'Night Drive', 'Night Drive.ssc'])).toBe('the player’s newer edit');
  });

  it('stay when only their update comes after a move of the same sync', async () => {
    const game = await buildGame();
    game.library.songs = [NEW_NIGHT_DRIVE];
    game.layout = 'by-genre';
    const movedSteps = ['Electronic', 'Night Drive', 'Night Drive.ssc'];
    await syncWithEditDuringDownload({ game, path: movedSteps });
    expect(await game.songsFolder.readText(movedSteps)).toBe('the player’s newer edit');
  });

  it('are not updated away in a party list’s copy', async () => {
    const game = await buildGame({ songs: [], partySongs: [NIGHT_DRIVE] });
    game.library.partyLists = [buildPartyList([NEW_NIGHT_DRIVE])];
    await syncWithEditDuringDownload({ game, path: PARTY_STEPS });
    expect(await game.songsFolder.readText(PARTY_STEPS)).toBe('the player’s newer edit');
  });

  it('are not removed with the party list’s folder when the list ends', async () => {
    const game = await buildGame({ songs: [], partySongs: [NIGHT_DRIVE, HARBOR_LIGHTS] });
    game.library.partyLists = [];
    game.library.songs = [NEW_SONG];
    await syncWithEditDuringSearch({ game, path: PARTY_STEPS });
    expect(await game.listFolder(['Party - Friday'])).toEqual(['Night Drive']);
    await game.sync();
    expect(await game.songsFolder.readText(PARTY_STEPS)).toBe('the player’s newer edit');
  });
});

describe('a press on a song’s row', () => {
  it('replaces the edited steps it was about, once', async () => {
    const game = await buildGame();
    await game.songsFolder.writeText({ path: STEPS, text: 'the edit the press is about' });
    game.choices = REPLACE;
    const outcome = await game.sync();
    expect(await game.songsFolder.readText(STEPS)).toContain('#VERSIONTAG:v1;');
    expect(getStatuses(outcome)).toEqual([[SONG_ID, 'synced']]);
  });

  it.each([
    ['during the sync', syncWithEditDuringSearch],
    ['during the download', syncWithEditDuringDownload],
  ])('never replaces an edit made after it, %s, and is forgotten so that the row asks again', async (_moment, syncWithEdit) => {
    const game = await buildGame();
    game.library.songs = [NIGHT_DRIVE, NEW_SONG];
    await game.songsFolder.writeText({ path: STEPS, text: 'the edit the press is about' });
    game.choices = REPLACE;
    const outcome = await syncWithEdit({ game });
    expect(await game.songsFolder.readText(STEPS)).toBe('the player’s newer edit');
    expect(getStatuses(outcome)).toContainEqual([SONG_ID, 'you-edited-this']);
    game.choices = getOpenChoices({ choices: REPLACE, finalPlan: outcome.finalPlan });
    await game.sync();
    expect(await game.songsFolder.readText(STEPS)).toBe('the player’s newer edit');
  });

  it.each([['replace', REPLACE], ['remove', REMOVE]])('to %s counts only for the steps it was saved with, however long the sync waits', async (_action, choices) => {
    const game = await buildGame();
    if (choices === REMOVE) game.library.songs = [];
    await game.songsFolder.writeText({ path: STEPS, text: 'the player’s newer edit' });
    game.choices = { ...choices, stepsKeysBySongId: new Map([[SONG_ID, 'the steps of the press']]) };
    const outcome = await game.sync();
    expect(await game.songsFolder.readText(STEPS)).toBe('the player’s newer edit');
    const openChoices = getOpenChoices({ choices: game.choices, finalPlan: outcome.finalPlan });
    expect([openChoices.replaceEditedSongIds.size, openChoices.removeFromGameSongIds.size, openChoices.stepsKeysBySongId?.size]).toEqual([0, 0, 0]);
  });

  it('made again during the sync, for the newer steps, waits for the next sync', async () => {
    const game = await buildGame();
    await game.songsFolder.writeText({ path: STEPS, text: 'the player’s newer edit' });
    game.choices = { ...REPLACE, stepsKeysBySongId: new Map([[SONG_ID, 'the steps of the first press']]) };
    const outcome = await game.sync();
    const newerPress = { ...REPLACE, stepsKeysBySongId: new Map([[SONG_ID, 'the steps of the second press']]) };
    expect([...getOpenChoices({ choices: newerPress, finalPlan: outcome.finalPlan }).replaceEditedSongIds]).toEqual([SONG_ID]);
  });
});

describe('a steps file the player added beside Sync’s', () => {
  const ADDED_STEPS = ['superstep', 'Night Drive', 'my steps.sm'];

  it('stays through an update, which goes on', async () => {
    const game = await buildGame();
    await game.songsFolder.writeText({ path: ADDED_STEPS, text: 'my own steps' });
    game.library.songs = [NEW_NIGHT_DRIVE];
    expect(getStatuses(await game.sync())).toEqual([[SONG_ID, 'synced']]);
    expect(await game.songsFolder.readText(STEPS)).toContain('#VERSIONTAG:v2;');
    expect(await game.songsFolder.readText(ADDED_STEPS)).toBe('my own steps');
  });

  it('is never written over, also when it has the name an update would use', async () => {
    const game = await buildGame();
    const steps = await game.songsFolder.readText(STEPS);
    const oldNamedSteps = ['superstep', 'Night Drive', 'Old name.ssc'];
    await game.songsFolder.writeText({ path: oldNamedSteps, text: steps ?? '' });
    await game.songsFolder.writeText({ path: STEPS, text: 'my own steps' });
    game.record = { ...game.record, installedSongs: game.record.installedSongs.map((song) => ({ ...song, chartHashesByFileName: { 'Old name.ssc': getChartHash(steps ?? '') } })) };
    game.library.songs = [NEW_NIGHT_DRIVE];
    await game.sync();
    expect(await game.songsFolder.readText(STEPS)).toBe('my own steps');
    expect(await game.songsFolder.readText(oldNamedSteps)).toContain('#VERSIONTAG:v2;');
  });

  it('keeps the folder when it is added while a pressed removal waits', async () => {
    const game = await buildGame();
    game.library.songs = [NEW_SONG];
    game.choices = REMOVE;
    await syncWithEditDuringSearch({ game, path: ADDED_STEPS });
    expect(await game.songsFolder.readText(ADDED_STEPS)).toBe('the player’s newer edit');
  });

  it('keeps a party list’s copy in the game when the list ends', async () => {
    const game = await buildGame({ songs: [], partySongs: [NIGHT_DRIVE] });
    const addedSteps = ['Party - Friday', 'Night Drive', 'my steps.sm'];
    await game.songsFolder.writeText({ path: addedSteps, text: 'my own steps' });
    game.library.partyLists = [];
    await game.sync();
    expect(await game.songsFolder.readText(addedSteps)).toBe('my own steps');
  });
});
