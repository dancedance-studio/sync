import { describe, expect, it } from 'vitest';
import { SignedOutError, type LibrarySongDetails } from '../dancedance-api/dancedance-api-types';
import { DancedanceClient } from '../dancedance-api/dancedance-client';
import type { HttpResponse } from '../network/http-client';
import type { InstalledSongsRecord } from '../ownership/installed-songs';
import type { ActivityLogEvent } from '../generators/generated-song-activity';
import { withRemovedVersionsForgotten } from '../song-versions/activity-song';
import { WITHHELD_VERSION, type PlayerVersion } from '../song-versions/player-version';
import type { VersionWithdrawal, WithdrawnSongIds } from '../song-versions/version-withdrawal';
import type { ActivityEvent } from '../writing/sync-executor';
import type { SyncOutcome } from './run-sync';
import { buildPartyList, NIGHT_DRIVE, PretendGame } from './testing/pretend-game';

const MIKA_VERSION: PlayerVersion = { maker: { kind: 'named', name: '@mika_steps' }, label: 'calm', numberOnPage: null, ladderStatus: 'pending' };
const OWN_SONG: LibrarySongDetails = { ...NIGHT_DRIVE, songPageId: 'page_night' };
const MIKA_SONG: LibrarySongDetails = { ...OWN_SONG, librarySongId: 'song_night_mika', titleTransliteration: 'Night Drive (2)', levels: [1, 3, 5, 7, null], playerVersion: MIKA_VERSION };

function getVersionOf({ record, librarySongId }: { record: InstalledSongsRecord; librarySongId: string }): PlayerVersion | undefined {
  return record.installedSongs.find((song) => song.librarySongId === librarySongId)?.known?.playerVersion;
}

function describeEvents(events: readonly ActivityEvent[]): string[] {
  return events.map(({ kind, song }) => [kind, song?.title, song?.makerName, song?.labelText].filter(Boolean).join(' | '));
}

/** Both versions are in the game: superstep's own and the player's. */
async function startGameWithTwoVersions(): Promise<PretendGame> {
  const game = new PretendGame();
  game.library.songs = [OWN_SONG, MIKA_SONG];
  await game.sync();
  return game;
}

describe('what the record knows about a song', () => {
  it('is what the site sent, for copies in the layout and in a party list’s folder', async () => {
    const game = new PretendGame();
    game.library.songs = [MIKA_SONG];
    game.library.partyLists = [buildPartyList([MIKA_SONG])];
    await game.sync();
    const known = { title: 'Night Drive', artist: 'Lumen Park', levels: [1, 3, 5, 7, null], songPageId: 'page_night', playerVersion: MIKA_VERSION };
    expect(game.record.installedSongs[0]?.known).toEqual(known);
    expect(game.record.partyFolders?.[0]?.installedSongs[0]?.known).toEqual(known);
  });

  it('follows the site at each sync, also for songs from an older record, without writing in the game', async () => {
    const game = await startGameWithTwoVersions();
    game.record = { ...game.record, installedSongs: game.record.installedSongs.map((song) => ({ ...song, known: undefined })) };
    game.library.songs = [OWN_SONG, { ...MIKA_SONG, playerVersion: { ...MIKA_VERSION, ladderStatus: 'nominated' } }];
    const outcome = await game.sync();
    expect(outcome.events).toEqual([]);
    expect(game.library.fetchedSongFileIds).toHaveLength(2);
    expect(getVersionOf({ record: game.record, librarySongId: MIKA_SONG.librarySongId })?.ladderStatus).toBe('nominated');
  });

  it('keeps the maker and the label of a version the player took out of the library, without the step', async () => {
    const game = await startGameWithTwoVersions();
    game.library.songs = [OWN_SONG];
    await game.sync();
    expect(getVersionOf({ record: game.record, librarySongId: MIKA_SONG.librarySongId })).toEqual({ ...MIKA_VERSION, ladderStatus: null });
  });

  it('keeps the last step of a party song while the site doesn’t say which lists there are', async () => {
    const game = new PretendGame();
    game.library.partyLists = [buildPartyList([MIKA_SONG])];
    await game.sync();
    game.library.fetchPartyLists = () => Promise.reject(new Error('no answer'));
    await game.sync();
    expect(game.record.partyFolders?.[0]?.installedSongs[0]?.known?.playerVersion?.ladderStatus).toBe('pending');
  });
});

/** What the settings would keep of these lines after a sync with this outcome. */
function forgetInActivity({ events, outcome }: { events: ActivityEvent[]; outcome: SyncOutcome }): ActivityLogEvent[] {
  return withRemovedVersionsForgotten({ events, withdrawalsBySongId: outcome.withdrawalsBySongId ?? new Map() });
}

function getWithdrawal(record: InstalledSongsRecord): VersionWithdrawal | undefined {
  return record.installedSongs.find((song) => song.librarySongId === MIKA_SONG.librarySongId)?.known?.withdrawal;
}

describe('a version the team removed', () => {
  function removeVersion(game: PretendGame): void {
    game.library.fetchWithdrawnSongIds = () => Promise.resolve({ songIds: [MIKA_SONG.librarySongId], removedForGoodSongIds: [MIKA_SONG.librarySongId] });
  }

  it('leaves no maker and no label anywhere in the record, also in the notes about cut-off changes', async () => {
    const game = await startGameWithTwoVersions();
    const mikaCopy = game.record.installedSongs.find((song) => song.librarySongId === MIKA_SONG.librarySongId) ?? null;
    game.library.partyLists = [buildPartyList([MIKA_SONG])];
    await game.sync();
    game.record = { ...game.record, startedWrites: [{ installId: 'other', groupName: 'superstep', installedSong: mikaCopy, partyFolder: null }] };
    // The game holds the hidden folder open, so the note stays in the record.
    await game.songsFolder.writeText({ path: ['superstep', '.dancedance-new-other', 'x.txt'], text: 'x' });
    game.songsFolder.removeFolder = () => Promise.resolve();
    game.library.songs = [OWN_SONG];
    removeVersion(game);
    await game.sync({ isOnlySync: false });
    expect(game.record.startedWrites).toHaveLength(1);
    expect(JSON.stringify(game.record)).not.toMatch(/mika_steps|calm/);
    expect(getVersionOf({ record: game.record, librarySongId: MIKA_SONG.librarySongId })).toEqual({ maker: { kind: 'withheld', name: 'another player' }, label: null, numberOnPage: null, ladderStatus: null });
  });

  it('is withheld in the outcome too, should the site still send its maker', async () => {
    const game = await startGameWithTwoVersions();
    removeVersion(game);
    game.library.partyLists = [buildPartyList([MIKA_SONG])];
    const outcome = await game.sync();
    expect(JSON.stringify([outcome.librarySongs, outcome.partyLists, outcome.events, outcome.record])).not.toMatch(/mika_steps|calm/);
    expect([...(outcome.withdrawalsBySongId ?? [])]).toEqual([[MIKA_SONG.librarySongId, 'removed-for-good']]);
  });

  it('is forgotten on disk even when the sync stops later on', async () => {
    const game = await startGameWithTwoVersions();
    removeVersion(game);
    game.library.songs = [OWN_SONG, { ...NIGHT_DRIVE, librarySongId: 'song_new' }];
    game.library.failuresBySongId.set('song_new', new Error('the network is gone'));
    await expect(game.sync()).rejects.toThrow('the network is gone');
    expect(JSON.stringify(game.record)).not.toMatch(/mika_steps|calm/);
  });

  it('is not known without the site’s list: nothing is forgotten and the sync goes on, unless signed out', async () => {
    const game = await startGameWithTwoVersions();
    for (const fetchWithdrawnSongIds of [() => Promise.resolve(null), () => Promise.reject(new Error('no answer'))]) {
      game.library.fetchWithdrawnSongIds = fetchWithdrawnSongIds;
      expect((await game.sync()).finalPlan.songPlans).toHaveLength(2);
      expect(getVersionOf({ record: game.record, librarySongId: MIKA_SONG.librarySongId })).toEqual(MIKA_VERSION);
    }
    game.library.fetchWithdrawnSongIds = () => Promise.reject(new SignedOutError());
    await expect(game.sync()).rejects.toBeInstanceOf(SignedOutError);
  });

  it('is forgotten in the record and in Activity when only a party list says that it is withheld', async () => {
    const game = new PretendGame();
    game.library.partyLists = [buildPartyList([MIKA_SONG])];
    const { events } = await game.sync();
    expect(describeEvents(events)).toEqual(['added | Night Drive | @mika_steps | calm']);
    game.library.partyLists = [buildPartyList([{ ...MIKA_SONG, playerVersion: WITHHELD_VERSION }])];
    game.library.fetchWithdrawnSongIds = () => Promise.resolve({ songIds: [], removedForGoodSongIds: [] });
    const outcome = await game.sync();
    const activity = forgetInActivity({ events, outcome });
    expect(activity).toMatchObject([{ song: { title: 'Night Drive', makerName: 'another player', labelText: null } }]);
    expect(JSON.stringify([game.record, activity])).not.toMatch(/mika_steps|calm/);
    expect(game.record.partyFolders?.[0]?.installedSongs[0]?.known?.withdrawal).toBe('unknown');
  });

  it('keeps the reason that it is gone for good with the saved facts', async () => {
    const game = await startGameWithTwoVersions();
    removeVersion(game);
    game.library.songs = [OWN_SONG];
    await game.sync();
    expect(getWithdrawal(game.record)).toBe('removed-for-good');
    game.library.fetchWithdrawnSongIds = () => Promise.reject(new Error('no answer'));
    await game.sync();
    expect(getWithdrawal(game.record)).toBe('removed-for-good');
  });
});

describe('a version the team hid', () => {
  async function startGameWithHiddenVersion(): Promise<{ game: PretendGame; events: ActivityEvent[]; outcome: SyncOutcome }> {
    const game = new PretendGame();
    game.library.songs = [OWN_SONG, MIKA_SONG];
    const { events } = await game.sync();
    game.library.songs = [OWN_SONG];
    game.library.fetchWithdrawnSongIds = () => Promise.resolve({ songIds: [MIKA_SONG.librarySongId], removedForGoodSongIds: [] });
    return { game, events, outcome: await game.sync() };
  }

  it('loses its maker and label in the record, and its Activity lines stay', async () => {
    const { game, events, outcome } = await startGameWithHiddenVersion();
    expect(JSON.stringify([game.record, outcome.librarySongs])).not.toMatch(/mika_steps|calm/);
    expect(getWithdrawal(game.record)).toBe('hidden');
    expect(forgetInActivity({ events, outcome })).toEqual(events);
  });

  it('has everything back once the team shows it again', async () => {
    const { game } = await startGameWithHiddenVersion();
    game.library.songs = [OWN_SONG, MIKA_SONG];
    game.library.fetchWithdrawnSongIds = () => Promise.resolve({ songIds: [], removedForGoodSongIds: [] });
    const outcome = await game.sync();
    expect(outcome.events).toEqual([]);
    expect(game.record.installedSongs.find((song) => song.librarySongId === MIKA_SONG.librarySongId)?.known).toEqual({ title: 'Night Drive', artist: 'Lumen Park', levels: MIKA_SONG.levels, songPageId: 'page_night', playerVersion: MIKA_VERSION });
  });

  it('is no longer called hidden when it is shown again to a player who took it out of the library', async () => {
    const { game } = await startGameWithHiddenVersion();
    game.library.fetchWithdrawnSongIds = () => Promise.resolve({ songIds: [], removedForGoodSongIds: [] });
    await game.sync();
    expect(getWithdrawal(game.record)).toBe('unknown');
  });

  it('counts as removed in Activity when the site doesn’t say which of the two it was', async () => {
    const { game, events } = await startGameWithHiddenVersion();
    game.library.fetchWithdrawnSongIds = () => Promise.resolve({ songIds: [MIKA_SONG.librarySongId] });
    const outcome = await game.sync();
    expect(getWithdrawal(game.record)).toBe('unknown');
    expect(JSON.stringify(forgetInActivity({ events, outcome }))).not.toMatch(/mika_steps|calm/);
  });
});

describe('the words saved with an Activity line', () => {
  it('name superstep only once another version is in the game at that moment, and never the step', async () => {
    const game = new PretendGame();
    game.library.songs = [OWN_SONG, MIKA_SONG];
    expect(describeEvents((await game.sync()).events)).toEqual(['added | Night Drive', 'added | Night Drive | @mika_steps | calm']);
    game.library.songs = [{ ...OWN_SONG, chartVersion: 'v2' }, { ...MIKA_SONG, chartVersion: 'v2' }];
    expect(describeEvents((await game.sync()).events)).toEqual(['updated | Night Drive | superstep', 'updated | Night Drive | @mika_steps | calm']);
  });

  it('name a version that left the library from what the record knows', async () => {
    const game = await startGameWithTwoVersions();
    game.library.songs = [MIKA_SONG];
    game.choices = { ...game.choices, removeFromGameSongIds: new Set([OWN_SONG.librarySongId]) };
    expect(describeEvents((await game.sync()).events)).toEqual(['removed | Night Drive | superstep']);
    expect(await game.listFolder(['superstep'])).toEqual(['Night Drive (2)']);
  });

  it('lose the maker and the label once the team removes the version for good, and nothing else changes', () => {
    const line = { kind: 'added' as const, at: '2026-12-25T12:00:00Z', folderPath: ['superstep', 'Night Drive'] };
    const removedLine: ActivityEvent = { ...line, librarySongId: 'mika', song: { title: 'Night Drive', makerName: '@mika_steps', labelText: 'calm' } };
    const hiddenLine: ActivityEvent = { ...removedLine, librarySongId: 'hidden' };
    const otherLine: ActivityEvent = { ...line, librarySongId: 'fox', song: { title: 'Night Drive', makerName: '@stepfox', labelText: '#2' } };
    const oldLine: ActivityEvent = { ...line, librarySongId: 'mika' };
    expect(withRemovedVersionsForgotten({ events: [removedLine, hiddenLine, otherLine, oldLine], withdrawalsBySongId: new Map([['mika', 'removed-for-good'], ['hidden', 'hidden']]) })).toEqual([{ ...removedLine, song: { title: 'Night Drive', makerName: 'another player', labelText: null } }, hiddenLine, otherLine, oldLine]);
  });
});

describe('asking the site for the hidden and removed versions', () => {
  function fetchWithdrawnSongIds(answer: HttpResponse<string>): Promise<WithdrawnSongIds | null> {
    const client = new DancedanceClient({ httpClient: { requestJson: () => Promise.reject(new Error('unused')), requestText: ({ url }) => (url === 'https://site.test/api/sync/library/removed' ? Promise.resolve(answer) : Promise.reject(new Error(url))), requestBytes: () => Promise.reject(new Error('unused')) }, siteUrl: 'https://site.test', deviceToken: 'token' });
    return client.fetchWithdrawnSongIds();
  }

  it('reads the ids, and which of them are gone for good', async () => {
    expect(await fetchWithdrawnSongIds({ status: 200, body: '{"songIds":["song_4","song_5"],"removedForGoodSongIds":["song_5"]}' })).toEqual({ songIds: ['song_4', 'song_5'], removedForGoodSongIds: ['song_5'] });
  });

  it.each(['', ',"removedForGoodSongIds":null', ',"removedForGoodSongIds":"song_4"', ',"removedForGoodSongIds":["song_4",7]'])('takes a missing or broken field as not known: %s', async (field) => {
    expect(await fetchWithdrawnSongIds({ status: 200, body: `{"songIds":["song_4",7]${field}}` })).toEqual({ songIds: ['song_4'] });
  });

  it.each([[404, '{"error":"Not found."}'], [200, '<!doctype html><title>superstep</title>'], [200, '{"songs":[]}'], [200, 'null']])('knows nothing from an older site (%i %s)', async (status, body) => {
    expect(await fetchWithdrawnSongIds({ status, body })).toBeNull();
  });

  it('says when the computer is signed out', async () => {
    await expect(fetchWithdrawnSongIds({ status: 401, body: '{}' })).rejects.toBeInstanceOf(SignedOutError);
  });
});
