import { describe, expect, it } from 'vitest';
import { checkInstalledSong } from '../ownership/installed-song-check';
import { getPartyFolders } from '../ownership/party-folders';
import { getOpenChoices } from '../planner/open-choices';
import type { PlayerChoices } from '../planner/sync-plan-types';
import type { SongsPath } from '../songs-folder/songs-path';
import { DancedanceApiError, type LibrarySongDetails, type SyncPartyList } from '../dancedance-api/dancedance-api-types';
import type { SyncOutcome } from './run-sync';
import { buildPartyList, NIGHT_DRIVE, PretendGame } from './testing/pretend-game';

const SONG_ID = NIGHT_DRIVE.librarySongId;
const LAYOUT_STEPS = ['superstep', 'Night Drive', 'Night Drive.ssc'];
const FRIDAY_STEPS = ['Party - Friday', 'Night Drive', 'Night Drive.ssc'];
const SATURDAY_STEPS = ['Party - Saturday', 'Night Drive', 'Night Drive.ssc'];
const MY_STEPS = 'my own steps';

function buildLists(songs: LibrarySongDetails[]): SyncPartyList[] {
  return [buildPartyList(songs), { ...buildPartyList(songs), partyListId: 'party_saturday', slug: 'saturday', name: 'Saturday', gameFolderName: 'Party - Saturday' }];
}

/** Night Drive in the normal folder and in two party lists, each copy with the player's own steps, and new ones on superstep. */
async function buildGameWithEditedCopies(): Promise<PretendGame> {
  const game = new PretendGame();
  game.library.songs = [NIGHT_DRIVE];
  game.library.partyLists = buildLists([NIGHT_DRIVE]);
  await game.sync();
  for (const path of [LAYOUT_STEPS, FRIDAY_STEPS, SATURDAY_STEPS]) await game.songsFolder.writeText({ path, text: MY_STEPS });
  return game;
}

async function getStepsKeyOfFridayCopy(game: PretendGame): Promise<string> {
  const installedSong = getPartyFolders(game.record).find((partyFolder) => partyFolder.partyListId === 'party_friday')?.installedSongs[0];
  if (!installedSong) throw new Error('Friday has no copy of Night Drive.');
  return (await checkInstalledSong({ songsFolder: game.songsFolder, installedSong })).stepsKey ?? '';
}

async function buildFridayPress(game: PretendGame): Promise<PlayerChoices> {
  return { ...game.choices, partyStepsKeysByListId: new Map([['party_friday', new Map([[SONG_ID, await getStepsKeyOfFridayCopy(game)]])]]) };
}

function getFridayStatus(outcome: SyncOutcome): string | undefined {
  return outcome.finalPlan.partyFolderPlans?.find((plan) => plan.partyListId === 'party_friday')?.songPlans[0]?.status;
}

function readSteps(game: PretendGame): Promise<(string | null)[]> {
  return Promise.all([LAYOUT_STEPS, FRIDAY_STEPS, SATURDAY_STEPS].map((path: SongsPath) => game.songsFolder.readText(path)));
}

describe('"Use library version" on one copy in one party list', () => {
  it('replaces that copy only, never the song’s copy in the normal folder or in another list', async () => {
    const game = await buildGameWithEditedCopies();
    game.choices = await buildFridayPress(game);
    const outcome = await game.sync();
    expect(await readSteps(game)).toEqual([MY_STEPS, expect.stringContaining('#VERSIONTAG:v1;'), MY_STEPS]);
    expect(getFridayStatus(outcome)).toBe('synced');
    expect(getOpenChoices({ choices: game.choices, finalPlan: outcome.finalPlan }).partyStepsKeysByListId?.size).toBe(0);
  });

  it('is needed: without it no copy with own steps changes, also when the normal folder’s copy was pressed', async () => {
    const game = await buildGameWithEditedCopies();
    game.library.partyLists = buildLists([{ ...NIGHT_DRIVE, chartVersion: 'v2' }]);
    game.choices = { ...game.choices, replaceEditedSongIds: new Set([SONG_ID]), updateSongIds: new Set([SONG_ID]) };
    await game.sync();
    expect(await readSteps(game)).toEqual([expect.stringContaining('#VERSIONTAG:v1;'), MY_STEPS, MY_STEPS]);
  });

  it('never replaces steps the player saved after it, and is then forgotten', async () => {
    const game = await buildGameWithEditedCopies();
    game.choices = await buildFridayPress(game);
    await game.songsFolder.writeText({ path: FRIDAY_STEPS, text: 'my newer steps' });
    const outcome = await game.sync();
    expect(await game.songsFolder.readText(FRIDAY_STEPS)).toBe('my newer steps');
    expect(getFridayStatus(outcome)).toBe('you-edited-this');
    expect(getOpenChoices({ choices: game.choices, finalPlan: outcome.finalPlan }).partyStepsKeysByListId?.size).toBe(0);
  });

  it('never replaces steps the player saves while the library’s are being downloaded', async () => {
    const game = await buildGameWithEditedCopies();
    game.choices = await buildFridayPress(game);
    const { library } = game;
    const fetchSongFiles = library.fetchSongFiles.bind(library);
    library.fetchSongFiles = async (options) => {
      await game.songsFolder.writeText({ path: FRIDAY_STEPS, text: 'my newer steps' });
      return fetchSongFiles(options);
    };
    await game.sync();
    expect(await game.songsFolder.readText(FRIDAY_STEPS)).toBe('my newer steps');
  });

  it('counts for nothing when it was saved without the steps it was about', async () => {
    const game = await buildGameWithEditedCopies();
    game.choices = { ...game.choices, partyStepsKeysByListId: new Map([['party_friday', new Map([[SONG_ID, '']])]]) };
    await game.sync();
    expect(await game.songsFolder.readText(FRIDAY_STEPS)).toBe(MY_STEPS);
  });

  it('waits for the next sync when superstep had an error, and then works', async () => {
    const game = await buildGameWithEditedCopies();
    game.choices = await buildFridayPress(game);
    game.library.failuresBySongId.set(SONG_ID, new DancedanceApiError({ status: 500, message: 'An error.' }));
    const outcome = await game.sync();
    expect(await game.songsFolder.readText(FRIDAY_STEPS)).toBe(MY_STEPS);
    expect(outcome.songFailures).toEqual([{ librarySongId: SONG_ID, partyListId: 'party_friday', reason: 'our-error' }]);
    game.choices = getOpenChoices({ choices: game.choices, finalPlan: outcome.finalPlan });
    game.library.failuresBySongId.clear();
    await game.sync();
    expect(await readSteps(game)).toEqual([MY_STEPS, expect.stringContaining('#VERSIONTAG:v1;'), MY_STEPS]);
  });

  it('is kept while the site doesn’t say which lists there are, and dropped once the list is gone', async () => {
    const game = await buildGameWithEditedCopies();
    const choices = await buildFridayPress(game);
    game.choices = choices;
    const { library } = game;
    const unknownLists = Object.assign(Object.create(library) as typeof library, { fetchPartyLists: () => Promise.reject(new Error('No lists.')) });
    const outcome = await game.sync({ library: unknownLists });
    expect(getOpenChoices({ choices, finalPlan: outcome.finalPlan }).partyStepsKeysByListId).toEqual(choices.partyStepsKeysByListId);
    game.library.partyLists = [];
    const outcomeWithoutLists = await game.sync();
    expect(await game.songsFolder.readText(FRIDAY_STEPS)).toBe(MY_STEPS);
    expect(getOpenChoices({ choices, finalPlan: outcomeWithoutLists.finalPlan }).partyStepsKeysByListId?.size).toBe(0);
  });

  it('does nothing for a song superstep hides, which has no steps to give any more', async () => {
    const game = await buildGameWithEditedCopies();
    game.choices = await buildFridayPress(game);
    game.library.partyLists = buildLists([{ ...NIGHT_DRIVE, hidden: { message: 'The team removed this version.' } }]);
    const outcome = await game.sync();
    expect(await game.songsFolder.readText(FRIDAY_STEPS)).toBe(MY_STEPS);
    expect([getFridayStatus(outcome), outcome.songFailures]).toEqual(['you-edited-this', []]);
  });
});
