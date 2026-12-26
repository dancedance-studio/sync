import { describe, expect, it } from 'vitest';
import { DancedanceApiError, SignedOutError } from '../dancedance-api/dancedance-api-types';
import { HttpRequestError } from '../network/http-client';
import { SongsFolderError } from '../songs-folder/songs-folder';
import { buildPartyList, HARBOR_LIGHTS, NIGHT_DRIVE, PretendGame } from './testing/pretend-game';
import type { SyncOutcome } from './run-sync';

const NO_NETWORK = new HttpRequestError({ failure: 'network', message: 'https://superstep.example/api/songs could not be reached.' });
const SERVER_ERROR = new DancedanceApiError({ status: 500, message: 'superstep answered with an error (500). Try again in a minute.' });
const NEW_NIGHT_DRIVE = { ...NIGHT_DRIVE, chartVersion: 'v2' };
const SONG_ID = NIGHT_DRIVE.librarySongId;

/** Night Drive and Harbor Lights are in the game, and superstep has new steps for Night Drive. */
async function buildGameWithUpdate(): Promise<PretendGame> {
  const game = new PretendGame();
  game.library.songs = [NIGHT_DRIVE, HARBOR_LIGHTS];
  await game.sync();
  game.library.songs = [NEW_NIGHT_DRIVE, HARBOR_LIGHTS];
  return game;
}

/** superstep gives the song's sound, then fails when Sync asks for its steps. */
function failSongFiles({ game, error }: { game: PretendGame; error: Error }): void {
  game.library.fetchSongFiles = () => Promise.reject(error);
}

function getFailedEvents(outcome: SyncOutcome) {
  return outcome.events.filter((event) => event.kind === 'failed').map(({ librarySongId, reason, isInGame, message }) => ({ librarySongId, reason, isInGame, message }));
}

describe('a song that couldn’t sync', () => {
  it.each([
    ['no-answer', NO_NETWORK, 'Couldn’t reach superstep. Maybe your internet is off.'],
    ['our-error', SERVER_ERROR, 'superstep had an error. It’s not your internet.'],
  ] as const)('says %s for an update, beside the plan, and its old steps stay', async (reason, error, message) => {
    const game = await buildGameWithUpdate();
    game.library.failuresBySongId.set(SONG_ID, error);
    const outcome = await game.sync();
    expect(outcome.songFailures).toEqual([{ librarySongId: SONG_ID, partyListId: null, reason }]);
    expect(outcome.finalPlan.songPlans.map((songPlan) => songPlan.status)).toEqual(['syncing', 'synced']);
    expect(getFailedEvents(outcome)).toEqual([{ librarySongId: SONG_ID, reason, isInGame: true, message }]);
    expect(await game.songsFolder.readText(['superstep', 'Night Drive', 'Night Drive.ssc'])).toContain('#VERSIONTAG:v1;');
  });

  it.each([['no-answer', NO_NETWORK], ['our-error', SERVER_ERROR]] as const)('says %s for a new song, which isn’t in the game yet', async (reason, error) => {
    const game = new PretendGame();
    game.library.songs = [NIGHT_DRIVE];
    failSongFiles({ game, error });
    const outcome = await game.sync();
    expect(outcome.songFailures).toEqual([{ librarySongId: SONG_ID, partyListId: null, reason }]);
    expect(getFailedEvents(outcome)).toMatchObject([{ librarySongId: SONG_ID, reason, isInGame: false }]);
    expect(await game.listFolder(['superstep'])).toEqual([]);
  });

  it('says our error for a new song whose sound superstep couldn’t give, not that the player must find audio', async () => {
    const game = await buildGameWithUpdate();
    game.library.songs = [{ ...NIGHT_DRIVE, librarySongId: 'song_new', title: 'Low Tide' }];
    game.library.failuresBySongId.set('song_new', SERVER_ERROR);
    const outcome = await game.sync();
    expect(outcome.songFailures).toEqual([{ librarySongId: 'song_new', partyListId: null, reason: 'our-error' }]);
    expect(outcome.events).toMatchObject([{ librarySongId: 'song_new', kind: 'failed', reason: 'our-error', isInGame: false, song: { title: 'Low Tide' } }]);
  });

  it.each([
    ['disk-full', { failure: 'disk-full', driveName: 'C:' }, 'Your disk is full. Free up space on C:, then try again.'],
    ['disk-full', { failure: 'disk-full' }, 'Your disk is full. Free up some space, then try again.'],
    ['file-in-use', { failure: 'locked' }, 'Your game or another program is using this song. Close it, then try again.'],
    ['other', { failure: 'no-permission' }, 'Sync isn’t allowed to change your Songs folder any more. Reconnect your game, then sync again.'],
  ] as const)('says %s for the computer’s own trouble %j, never superstep’s answer', async (reason, folderFailure, message) => {
    const game = await buildGameWithUpdate();
    game.songsFolder.writeText = () => Promise.reject(new SongsFolderError({ ...folderFailure, message: 'A raw error.' }));
    const outcome = await game.sync();
    expect(outcome.songFailures).toEqual([{ librarySongId: SONG_ID, partyListId: null, reason }]);
    expect(outcome.finalPlan.songPlans.map((songPlan) => songPlan.status)).toEqual(['syncing', 'synced']);
    expect(getFailedEvents(outcome)).toEqual([{ librarySongId: SONG_ID, reason: undefined, isInGame: undefined, message }]);
  });

  it('blames neither the internet nor superstep when the computer is signed out in the middle', async () => {
    const game = await buildGameWithUpdate();
    game.library.failuresBySongId.set(SONG_ID, new SignedOutError());
    const outcome = await game.sync();
    expect(outcome.songFailures).toMatchObject([{ reason: 'other' }]);
    expect(getFailedEvents(outcome)[0]?.message).toBe(new SignedOutError().message);
  });

  it('is forgotten once the next sync brings it', async () => {
    const game = await buildGameWithUpdate();
    game.library.failuresBySongId.set(SONG_ID, NO_NETWORK);
    await game.sync();
    game.library.failuresBySongId.clear();
    const outcome = await game.sync();
    expect(outcome.songFailures).toEqual([]);
    expect(outcome.finalPlan.songPlans.map((songPlan) => songPlan.status)).toEqual(['synced', 'synced']);
  });

  it('names the party list when it is that list’s copy', async () => {
    const game = new PretendGame();
    game.library.songs = [NIGHT_DRIVE];
    await game.sync();
    game.library.partyLists = [buildPartyList([NIGHT_DRIVE])];
    failSongFiles({ game, error: NO_NETWORK });
    expect((await game.sync()).songFailures).toEqual([{ librarySongId: SONG_ID, partyListId: 'party_friday', reason: 'no-answer' }]);
  });

  it('is no failure when the player edited the steps meanwhile: the row asks them instead', async () => {
    const game = await buildGameWithUpdate();
    const { library } = game;
    const fetchSongFiles = library.fetchSongFiles.bind(library);
    library.fetchSongFiles = async (options) => {
      await game.songsFolder.writeText({ path: ['superstep', 'Night Drive', 'Night Drive.ssc'], text: 'my newer steps' });
      return fetchSongFiles(options);
    };
    const outcome = await game.sync();
    expect(outcome.finalPlan.songPlans[0]?.status).toBe('you-edited-this');
    expect(outcome.songFailures).toEqual([]);
  });

  it('gives the raw error to the caller’s log only', async () => {
    const game = await buildGameWithUpdate();
    game.library.failuresBySongId.set(SONG_ID, NO_NETWORK);
    const loggedFailures: unknown[] = [];
    const outcome = await game.sync({ onSongFailure: (failure) => { loggedFailures.push(failure); } });
    expect(loggedFailures).toMatchObject([{ librarySongId: SONG_ID, error: { cause: NO_NETWORK } }]);
    expect(JSON.stringify(outcome.events)).not.toContain('https:');
  });
});
