import type { AudioFingerprint } from '../../audio-matching/audio-match';
import type { LibrarySongDetails, SyncPartyList } from '../../dancedance-api/dancedance-api-types';
import type { HttpClient } from '../../network/http-client';
import { buildEmptyInstalledSongsRecord, type InstalledSongsRecord } from '../../ownership/installed-songs';
import type { FolderLayout } from '../../layout/folder-layout';
import type { PlayerChoices } from '../../planner/sync-plan-types';
import { MemorySongsFolder } from '../../songs-folder/memory-songs-folder';
import type { SongsPath } from '../../songs-folder/songs-path';
import type { WithdrawnSongIds } from '../../song-versions/version-withdrawal';
import type { SongFiles } from '../../writing/song-writer';
import { runSync, type SyncLibrary, type SyncOutcome, type SyncPorts, type SyncSettings } from '../run-sync';

export const NIGHT_DRIVE: LibrarySongDetails = { librarySongId: 'song_night', slug: 'night-drive', title: 'Night Drive', artist: 'Lumen Park', album: null, genre: 'Electronic', lengthSeconds: 221, levels: [2, 4, 6, 9, null], bpm: 118, videoId: null, chartVersion: 'v1', imageKinds: ['banner'], hasFingerprint: true };
export const HARBOR_LIGHTS: LibrarySongDetails = { ...NIGHT_DRIVE, librarySongId: 'song_harbor', slug: 'harbor-lights', title: 'Harbor Lights', artist: 'Glass Harbor' };

const UNUSED_HTTP: HttpClient = { requestJson: () => Promise.reject(new Error('unused')), requestText: () => Promise.reject(new Error('unused')), requestBytes: () => Promise.reject(new Error('unused')) };

export function buildPartyList(songs: LibrarySongDetails[]): SyncPartyList {
  return { partyListId: 'party_friday', slug: 'friday', name: 'Friday', gameFolderName: 'Party - Friday', endsAt: null, songs };
}

/** superstep as a sync sees it; a test makes one song's answers fail with failuresBySongId. */
export class PretendLibrary implements SyncLibrary {
  songs: LibrarySongDetails[] = [];
  partyLists: SyncPartyList[] = [];
  readonly failuresBySongId = new Map<string, Error>();
  readonly fetchedFingerprintIds: string[] = [];
  readonly fetchedSongFileIds: string[] = [];

  fetchLibrary(): Promise<LibrarySongDetails[]> {
    return Promise.resolve(this.songs);
  }

  fetchPartyLists(): Promise<SyncPartyList[]> {
    return Promise.resolve(this.partyLists);
  }

  fetchWithdrawnSongIds(): Promise<WithdrawnSongIds | null> {
    return Promise.resolve(null);
  }

  fetchFingerprint(librarySongId: string): Promise<AudioFingerprint> {
    this.fetchedFingerprintIds.push(librarySongId);
    const failure = this.failuresBySongId.get(librarySongId);
    return failure ? Promise.reject(failure) : Promise.resolve({ envelope: [1], rateHertz: 100 });
  }

  fetchSongFiles({ librarySongId, chartVersion }: { librarySongId: string; chartVersion: string }): Promise<SongFiles> {
    this.fetchedSongFileIds.push(librarySongId);
    const failure = this.failuresBySongId.get(librarySongId);
    if (failure) return Promise.reject(failure);
    return Promise.resolve({ sscText: `#TITLE:${librarySongId};\n#OFFSET:-0.100000;\n#VERSIONTAG:${chartVersion};\n`, images: [{ fileName: 'banner.png', bytes: new Uint8Array([137, 80, 78, 71]) }] });
  }
}

/** A game, a library and the record, for whole syncs with the real planner and writer. Every song's music is found. */
export class PretendGame {
  readonly songsFolder = new MemorySongsFolder();
  readonly library = new PretendLibrary();
  record: InstalledSongsRecord = buildEmptyInstalledSongsRecord();
  choices: PlayerChoices = { replaceEditedSongIds: new Set(), removeFromGameSongIds: new Set(), updateSongIds: new Set() };
  layout: FolderLayout = 'one-group';
  private idCount = 0;

  async sync(portOverrides: Partial<SyncPorts> = {}): Promise<SyncOutcome> {
    return runSync({ ports: { ...this.buildPorts(), ...portOverrides }, settings: this.buildSettings() });
  }

  async listFolder(path: SongsPath): Promise<string[]> {
    return (await this.songsFolder.listEntries(path)).map((entry) => entry.name).sort((first, second) => first.localeCompare(second));
  }

  buildPorts(): SyncPorts {
    return {
      songsFolder: this.songsFolder,
      library: this.library,
      recordStore: { load: () => Promise.resolve(this.record), save: (record) => { this.record = record; return Promise.resolve(); } },
      httpClient: UNUSED_HTTP,
      checkAudioSource: ({ sourceId }) => Promise.resolve({ kind: 'matched', sourceId, shiftSeconds: 0 }),
      downloadAddonFile: () => Promise.reject(new Error('unused')),
      createId: () => `id-${String((this.idCount += 1))}`,
      getNow: () => '2026-12-25T12:00:00Z',
      isOnlySync: true,
    };
  }

  private buildSettings(): SyncSettings {
    const songIds = [...this.library.songs, ...this.library.partyLists.flatMap((partyList) => partyList.songs)].map((song) => song.librarySongId);
    for (const songId of songIds) this.songsFolder.addMusicSource({ sourceId: `music:${songId}`, bytes: new Uint8Array([79, 103, 103, 83]) });
    return { layout: this.layout, shouldUpdateAutomatically: true, choices: this.choices, pickedSourceIdsBySongId: new Map(songIds.map((songId) => [songId, `music:${songId}`])), musicIndex: null, addons: [] };
  }
}
