import { describe, expect, it } from 'vitest';
import type { AudioFingerprint } from '../audio-matching/audio-match';
import type { LibrarySongDetails, SyncPartyList } from '../dancedance-api/dancedance-api-types';
import type { FolderLayout } from '../layout/folder-layout';
import { getChartHash } from '../ownership/chart-hash';
import { buildEmptyInstalledSongsRecord, withInstalledSong, withOwnedGroup, type InstalledSong, type InstalledSongsRecord } from '../ownership/installed-songs';
import { findPartyFolder } from '../ownership/party-folders';
import { buildSongFolderMarkerText, SONG_FOLDER_MARKER_FILE_NAME } from '../ownership/song-folder-marker';
import type { HttpClient } from '../network/http-client';
import { MemorySongsFolder } from '../songs-folder/memory-songs-folder';
import type { SongsPath } from '../songs-folder/songs-path';
import type { SongFiles } from '../writing/song-writer';
import { runSync, type SyncLibrary, type SyncOutcome, type SyncPorts, type SyncSettings } from './run-sync';

/**
 * Folders Sync made under its earlier folder names. A player who synced then still has them in the game and in the
 * record, so they are written here as plain text, not taken from ONE_GROUP_NAME and CLASH_PREFIX.
 */
const EARLIER_ONE_GROUP_NAME = 'dancedance.studio';
const EARLIER_CLASH_PREFIX = 'dancedance.studio - ';

const CHEAP_THRILLS: LibrarySongDetails = { librarySongId: 'a', slug: 'cheap-thrills', title: 'Cheap Thrills', artist: 'Sia', album: null, genre: 'Pop', lengthSeconds: 224, levels: [2, 4, 6, 9, null], bpm: 90, videoId: null, chartVersion: 'v1', imageKinds: ['banner'], hasFingerprint: true };
const WATCH_ME: LibrarySongDetails = { ...CHEAP_THRILLS, librarySongId: 'b', slug: 'watch-me', title: 'Watch Me', artist: 'Silento', genre: 'Hip-Hop' };

const UNUSED_HTTP: HttpClient = { requestJson: () => Promise.reject(new Error('unused')), requestText: () => Promise.reject(new Error('unused')), requestBytes: () => Promise.reject(new Error('unused')) };

/** Counts every download and audio check, so a test can show a moved song is never fetched or searched again. */
class CountingLibrary implements SyncLibrary {
  librarySongs: LibrarySongDetails[] = [];
  partyLists: SyncPartyList[] | null = [];
  readonly fetchedSongIds: string[] = [];
  readonly fetchedFingerprintIds: string[] = [];

  fetchLibrary(): Promise<LibrarySongDetails[]> {
    return Promise.resolve(this.librarySongs);
  }

  fetchPartyLists(): Promise<SyncPartyList[] | null> {
    return Promise.resolve(this.partyLists);
  }

  fetchFingerprint(librarySongId: string): Promise<AudioFingerprint> {
    this.fetchedFingerprintIds.push(librarySongId);
    return Promise.resolve({ envelope: [1], rateHertz: 100 });
  }

  fetchSongFiles({ librarySongId, chartVersion }: { librarySongId: string; chartVersion: string }): Promise<SongFiles> {
    this.fetchedSongIds.push(librarySongId);
    return Promise.resolve({ sscText: `#TITLE:${librarySongId};\n#VERSIONTAG:${chartVersion};\n`, images: [] });
  }
}

/** A game that was synced under the earlier folder names, synced again with the real planner and executor. */
class EarlierGame {
  readonly songsFolder = new MemorySongsFolder();
  readonly library = new CountingLibrary();
  record: InstalledSongsRecord = buildEmptyInstalledSongsRecord();
  layout: FolderLayout = 'one-group';
  audioCheckCount = 0;

  /** The song folder as Sync wrote it: steps, the player's music, a banner and the marker. */
  async installSong({ song, folderPath }: { song: LibrarySongDetails; folderPath: SongsPath }): Promise<InstalledSong> {
    const installedSong = await this.writeSongFolder({ song, folderPath });
    this.record = withOwnedGroup({ record: withInstalledSong({ record: this.record, installedSong }), groupName: folderPath[0] ?? '' });
    return installedSong;
  }

  async writeSongFolder({ song, folderPath }: { song: LibrarySongDetails; folderPath: SongsPath }): Promise<InstalledSong> {
    const sscFileName = `${folderPath.at(-1) ?? ''}.ssc`;
    const sscText = `#TITLE:${song.title};\n#VERSIONTAG:${song.chartVersion};\n`;
    const installedSong: InstalledSong = { librarySongId: song.librarySongId, chartVersion: song.chartVersion, installId: `earlier-${folderPath.join('/')}`, folderPath, chartHashesByFileName: { [sscFileName]: getChartHash(sscText) }, music: { fileName: 'music.ogg', shiftSeconds: 0.2 }, installedAt: '2026-11-01T10:00:00Z' };
    await this.songsFolder.writeText({ path: [...folderPath, sscFileName], text: sscText });
    await this.songsFolder.writeBytes({ path: [...folderPath, 'music.ogg'], bytes: new Uint8Array([79, 103, 103, 83, song.librarySongId.charCodeAt(0)]) });
    await this.songsFolder.writeBytes({ path: [...folderPath, 'banner.png'], bytes: new Uint8Array([137, 80, 78, 71]) });
    await this.songsFolder.writeText({ path: [...folderPath, SONG_FOLDER_MARKER_FILE_NAME], text: buildSongFolderMarkerText(installedSong) });
    return installedSong;
  }

  async sync(): Promise<SyncOutcome> {
    const outcome = await runSync({ ports: this.buildPorts(), settings: this.buildSettings() });
    this.record = outcome.record;
    return outcome;
  }

  async listFolder(path: SongsPath): Promise<string[]> {
    return (await this.songsFolder.listEntries(path)).map((entry) => entry.name).sort((first, second) => first.localeCompare(second));
  }

  /** Every file in a song folder, by name, so a test can compare a folder before and after it moved. */
  async readSongFiles(folderPath: SongsPath): Promise<Record<string, string | number[]>> {
    const fileNames = (await this.songsFolder.listEntries(folderPath)).filter((entry) => !entry.isFolder).map((entry) => entry.name);
    const files: Record<string, string | number[]> = {};
    for (const fileName of fileNames) files[fileName] = (await this.songsFolder.readText([...folderPath, fileName])) ?? [...(this.songsFolder.readBytes([...folderPath, fileName]) ?? [])];
    return files;
  }

  getInstallIdsBySongId(): Record<string, string> {
    return Object.fromEntries(this.record.installedSongs.map((installedSong) => [installedSong.librarySongId, installedSong.installId]));
  }

  private buildPorts(): SyncPorts {
    return {
      songsFolder: this.songsFolder,
      library: this.library,
      recordStore: { load: () => Promise.resolve(this.record), save: (record) => { this.record = record; return Promise.resolve(); } },
      httpClient: UNUSED_HTTP,
      checkAudioSource: ({ sourceId }) => {
        this.audioCheckCount += 1;
        return Promise.resolve({ kind: 'different-edit', sourceId });
      },
      downloadAddonFile: () => Promise.reject(new Error('unused')),
      createId: () => 'new-install',
      getNow: () => '2026-12-19T12:00:00Z',
    };
  }

  private buildSettings(): SyncSettings {
    return { layout: this.layout, shouldUpdateAutomatically: true, choices: { replaceEditedSongIds: new Set(), removeFromGameSongIds: new Set(), updateSongIds: new Set() }, pickedSourceIdsBySongId: new Map(), musicIndex: null, addons: [] };
  }
}

function getEventRows(outcome: SyncOutcome): string[][] {
  return outcome.events.map((event) => [event.librarySongId, event.kind, event.folderPath.join('/')]);
}

/** Nothing was downloaded, searched or written again: the songs only changed folders. */
function expectNothingFetched(game: EarlierGame): void {
  expect(game.library.fetchedSongIds).toEqual([]);
  expect(game.library.fetchedFingerprintIds).toEqual([]);
  expect(game.audioCheckCount).toBe(0);
}

/** The plan right after the sync, and a whole sync after that, have nothing left to do. */
async function expectNothingLeftToDo({ game, outcome }: { game: EarlierGame; outcome: SyncOutcome }): Promise<void> {
  expect(outcome.finalPlan.songPlans.flatMap((songPlan) => songPlan.actions)).toEqual([]);
  expect(outcome.finalPlan.forgetActions).toEqual([]);
  const secondOutcome = await game.sync();
  expect(secondOutcome.events).toEqual([]);
  expectNothingFetched(game);
}

describe('a game synced under the earlier folder names', () => {
  it('moves every song of the one group into the superstep group, files untouched, and removes the emptied group', async () => {
    const game = new EarlierGame();
    game.library.librarySongs = [CHEAP_THRILLS, WATCH_ME];
    await game.installSong({ song: CHEAP_THRILLS, folderPath: [EARLIER_ONE_GROUP_NAME, 'Cheap Thrills'] });
    await game.installSong({ song: WATCH_ME, folderPath: [EARLIER_ONE_GROUP_NAME, 'Watch Me'] });
    const filesBefore = await game.readSongFiles([EARLIER_ONE_GROUP_NAME, 'Cheap Thrills']);
    const installIdsBefore = game.getInstallIdsBySongId();
    const outcome = await game.sync();

    expect(getEventRows(outcome)).toEqual([['a', 'moved', 'superstep/Cheap Thrills'], ['b', 'moved', 'superstep/Watch Me']]);
    expectNothingFetched(game);
    expect(await game.listFolder([])).toEqual(['superstep']);
    expect(await game.listFolder(['superstep'])).toEqual(['Cheap Thrills', 'Watch Me']);
    expect(await game.readSongFiles(['superstep', 'Cheap Thrills'])).toEqual(filesBefore);
    expect(filesBefore).toHaveProperty(['music.ogg']);
    expect(game.getInstallIdsBySongId()).toEqual(installIdsBefore);
    expect(game.record.ownedGroupNames).toEqual(['superstep']);
    expect(outcome.finalPlan.songPlans.map((songPlan) => songPlan.status)).toEqual(['synced', 'synced']);
    await expectNothingLeftToDo({ game, outcome });
  });

  it('moves the player’s groups to the superstep prefix in the “My groups” layout', async () => {
    const game = new EarlierGame();
    game.layout = 'my-groups';
    game.library.librarySongs = [{ ...CHEAP_THRILLS, groupFolderName: 'Warm-up' }, { ...WATCH_ME, groupFolderName: null }];
    await game.installSong({ song: CHEAP_THRILLS, folderPath: [`${EARLIER_CLASH_PREFIX}Warm-up`, 'Cheap Thrills'] });
    await game.installSong({ song: WATCH_ME, folderPath: [`${EARLIER_CLASH_PREFIX}Ungrouped`, 'Watch Me'] });
    const outcome = await game.sync();

    expect(getEventRows(outcome)).toEqual([['a', 'moved', 'superstep - Warm-up/Cheap Thrills'], ['b', 'moved', 'superstep - Ungrouped/Watch Me']]);
    expectNothingFetched(game);
    expect(await game.listFolder([])).toEqual(['superstep - Ungrouped', 'superstep - Warm-up']);
    expect(game.record.ownedGroupNames).toEqual(['superstep - Warm-up', 'superstep - Ungrouped']);
    await expectNothingLeftToDo({ game, outcome });
  });

  it('moves only the group the player’s own “Pop” forced to the prefix, and leaves their Pop and our plain groups alone', async () => {
    const game = new EarlierGame();
    game.layout = 'by-genre';
    game.library.librarySongs = [CHEAP_THRILLS, WATCH_ME];
    await game.songsFolder.writeText({ path: ['Pop', 'Their Song', 'their.ssc'], text: 'the player’s own song' });
    await game.installSong({ song: CHEAP_THRILLS, folderPath: [`${EARLIER_CLASH_PREFIX}Pop`, 'Cheap Thrills'] });
    await game.installSong({ song: WATCH_ME, folderPath: ['Hip-Hop', 'Watch Me'] });
    const outcome = await game.sync();

    expect(getEventRows(outcome)).toEqual([['a', 'moved', 'superstep - Pop/Cheap Thrills']]);
    expectNothingFetched(game);
    expect(await game.listFolder([])).toEqual(['Hip-Hop', 'Pop', 'superstep - Pop']);
    expect(await game.listFolder(['Pop'])).toEqual(['Their Song']);
    expect(await game.songsFolder.readText(['Pop', 'Their Song', 'their.ssc'])).toBe('the player’s own song');
    expect(game.record.ownedGroupNames).toEqual(['Hip-Hop', 'superstep - Pop']);
    await expectNothingLeftToDo({ game, outcome });
  });

  it('moves a song the player edited with their steps as they are, and never updates it', async () => {
    const game = new EarlierGame();
    game.library.librarySongs = [{ ...CHEAP_THRILLS, chartVersion: 'v2' }];
    await game.installSong({ song: CHEAP_THRILLS, folderPath: [EARLIER_ONE_GROUP_NAME, 'Cheap Thrills'] });
    await game.songsFolder.writeText({ path: [EARLIER_ONE_GROUP_NAME, 'Cheap Thrills', 'Cheap Thrills.ssc'], text: 'the player’s own steps' });
    const filesBefore = await game.readSongFiles([EARLIER_ONE_GROUP_NAME, 'Cheap Thrills']);
    const outcome = await game.sync();

    expect(getEventRows(outcome)).toEqual([['a', 'moved', 'superstep/Cheap Thrills']]);
    expectNothingFetched(game);
    expect(await game.readSongFiles(['superstep', 'Cheap Thrills'])).toEqual(filesBefore);
    expect(await game.songsFolder.readText(['superstep', 'Cheap Thrills', 'Cheap Thrills.ssc'])).toBe('the player’s own steps');
    expect(outcome.finalPlan.songPlans.map((songPlan) => songPlan.status)).toEqual(['you-edited-this']);
    expect(await game.listFolder([])).toEqual(['superstep']);
    await expectNothingLeftToDo({ game, outcome });
  });

  it('never moves into a “superstep” folder the player made: ours takes the prefix', async () => {
    const game = new EarlierGame();
    game.library.librarySongs = [CHEAP_THRILLS];
    await game.songsFolder.writeText({ path: ['superstep', 'Their Song', 'their.ssc'], text: 'the player’s own song' });
    await game.installSong({ song: CHEAP_THRILLS, folderPath: [EARLIER_ONE_GROUP_NAME, 'Cheap Thrills'] });
    const outcome = await game.sync();

    expect(getEventRows(outcome)).toEqual([['a', 'moved', 'superstep - superstep/Cheap Thrills']]);
    expectNothingFetched(game);
    expect(await game.listFolder([])).toEqual(['superstep', 'superstep - superstep']);
    expect(await game.listFolder(['superstep'])).toEqual(['Their Song']);
    expect(await game.songsFolder.readText(['superstep', 'Their Song', 'their.ssc'])).toBe('the player’s own song');
    expect(game.record.ownedGroupNames).toEqual(['superstep - superstep']);
    await expectNothingLeftToDo({ game, outcome });
  });

  it('keeps the earlier group, and keeps owning it, while the player’s own folders are in it', async () => {
    const game = new EarlierGame();
    game.library.librarySongs = [CHEAP_THRILLS];
    await game.installSong({ song: CHEAP_THRILLS, folderPath: [EARLIER_ONE_GROUP_NAME, 'Cheap Thrills'] });
    await game.songsFolder.writeText({ path: [EARLIER_ONE_GROUP_NAME, 'Their Song', 'their.ssc'], text: 'the player’s own song' });
    const outcome = await game.sync();

    expect(getEventRows(outcome)).toEqual([['a', 'moved', 'superstep/Cheap Thrills']]);
    expect(await game.listFolder([])).toEqual([EARLIER_ONE_GROUP_NAME, 'superstep']);
    expect(await game.listFolder([EARLIER_ONE_GROUP_NAME])).toEqual(['Their Song']);
    expect(await game.songsFolder.readText([EARLIER_ONE_GROUP_NAME, 'Their Song', 'their.ssc'])).toBe('the player’s own song');
    expect(game.record.ownedGroupNames).toEqual([EARLIER_ONE_GROUP_NAME, 'superstep']);
    await expectNothingLeftToDo({ game, outcome });
  });

  it('leaves a song that left the library where it is, so the earlier group stays for it', async () => {
    const game = new EarlierGame();
    game.library.librarySongs = [CHEAP_THRILLS];
    await game.installSong({ song: CHEAP_THRILLS, folderPath: [EARLIER_ONE_GROUP_NAME, 'Cheap Thrills'] });
    await game.installSong({ song: WATCH_ME, folderPath: [EARLIER_ONE_GROUP_NAME, 'Watch Me'] });
    const outcome = await game.sync();

    expect(getEventRows(outcome)).toEqual([['a', 'moved', 'superstep/Cheap Thrills']]);
    expect(outcome.finalPlan.songPlans.map((songPlan) => [songPlan.librarySongId, songPlan.status])).toEqual([['a', 'synced'], ['b', 'removed-from-library']]);
    expect(await game.listFolder([EARLIER_ONE_GROUP_NAME])).toEqual(['Watch Me']);
    expect(game.record.ownedGroupNames).toEqual([EARLIER_ONE_GROUP_NAME, 'superstep']);
    await expectNothingLeftToDo({ game, outcome });
  });

  it('keeps a party folder that took the earlier prefix where it is, so its songs keep their scores', async () => {
    const game = new EarlierGame();
    const partyGroupName = `${EARLIER_CLASH_PREFIX}Party - Maya bday`;
    await game.songsFolder.writeText({ path: ['Party - Maya bday', 'Their Song', 'their.ssc'], text: 'the player’s own song' });
    const copy = await game.writeSongFolder({ song: CHEAP_THRILLS, folderPath: [partyGroupName, 'Cheap Thrills'] });
    game.record = { ...withOwnedGroup({ record: game.record, groupName: partyGroupName }), partyFolders: [{ partyListId: 'party_maya', listName: 'Maya bday', baseName: 'Party - Maya bday', groupName: partyGroupName, installedSongs: [copy] }] };
    game.library.partyLists = [{ partyListId: 'party_maya', slug: 'maya-bday-7q2xk', name: 'Maya bday', gameFolderName: 'Party - Maya bday', endsAt: null, songs: [CHEAP_THRILLS] }];
    const outcome = await game.sync();

    expect(outcome.events).toEqual([]);
    expectNothingFetched(game);
    expect(await game.listFolder([])).toEqual([partyGroupName, 'Party - Maya bday']);
    expect(findPartyFolder({ record: game.record, partyListId: 'party_maya' })?.groupName).toBe(partyGroupName);
    expect(outcome.finalPlan.partyFolderPlans?.flatMap((folderPlan) => folderPlan.songPlans.map((songPlan) => songPlan.status))).toEqual(['synced']);
  });
});
