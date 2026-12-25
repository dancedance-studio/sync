import type { LibrarySongDetails } from '../dancedance-api/dancedance-api-types';
import type { InstalledSong, InstalledSongsRecord } from '../ownership/installed-songs';
import { WITHHELD_VERSION, type SongVersionFields } from './player-version';

/**
 * What superstep last said about a song that is in the game, for when it sends the song no more or can't be reached.
 * The title and artist are missing for a song Sync only knows to be removed.
 */
export interface KnownSong extends SongVersionFields {
  title?: string;
  artist?: string;
  levels?: readonly (number | null)[];
}

/** One sync's answer from superstep about the player's songs. */
export interface SongsAnswer {
  librarySongs: readonly LibrarySongDetails[];
  /** The songs of the synced party lists; null when superstep didn't say. */
  partySongs: readonly LibrarySongDetails[] | null;
  removedSongIds: ReadonlySet<string>;
}

export function buildKnownSong({ title, artist, levels, songPageId, playerVersion }: LibrarySongDetails): KnownSong {
  return { title, artist, levels, ...(songPageId === undefined ? {} : { songPageId }), ...(playerVersion === undefined ? {} : { playerVersion }) };
}

/** A removed version's name or label can be the reason it was removed, so nothing of them stays anywhere in Sync. */
export function withRemovedVersionsWithheld<Song extends SongVersionFields & { librarySongId: string }>({ songs, removedSongIds }: { songs: readonly Song[]; removedSongIds: ReadonlySet<string> }): Song[] {
  return songs.map((song) => (removedSongIds.has(song.librarySongId) ? { ...song, playerVersion: WITHHELD_VERSION } : song));
}

/**
 * Brings what the record knows about each song up to date, also in the notes about changes that were cut off. It gives
 * the same record back when nothing changed, and never touches the game.
 */
export function withKnownSongs({ record, answer }: { record: InstalledSongsRecord; answer: SongsAnswer }): InstalledSongsRecord {
  const songsById = new Map([...(answer.partySongs ?? []), ...answer.librarySongs].map((song) => [song.librarySongId, song]));
  const update = (installedSong: InstalledSong): InstalledSong => withKnownSong({ installedSong, known: getKnownSong({ installedSong, songsById, answer }) });
  const updatedRecord: InstalledSongsRecord = {
    ...record,
    installedSongs: record.installedSongs.map(update),
    ...(record.partyFolders ? { partyFolders: record.partyFolders.map((partyFolder) => ({ ...partyFolder, installedSongs: partyFolder.installedSongs.map(update) })) } : {}),
    ...(record.startedWrites ? { startedWrites: record.startedWrites.map((startedWrite) => ({ ...startedWrite, installedSong: startedWrite.installedSong && update(startedWrite.installedSong) })) } : {}),
  };
  return JSON.stringify(updatedRecord) === JSON.stringify(record) ? record : updatedRecord;
}

function getKnownSong({ installedSong, songsById, answer }: { installedSong: InstalledSong; songsById: ReadonlyMap<string, LibrarySongDetails>; answer: SongsAnswer }): KnownSong | undefined {
  const { librarySongId, known } = installedSong;
  const song = songsById.get(librarySongId);
  const sentSong = song && buildKnownSong(song);
  if (answer.removedSongIds.has(librarySongId)) return { ...known, ...sentSong, playerVersion: WITHHELD_VERSION };
  if (sentSong) return sentSong;
  // The song may still be in a party list that superstep didn't send this time.
  if (!known?.playerVersion || answer.partySongs === null) return known;
  return { ...known, playerVersion: { ...known.playerVersion, ladderStatus: null } };
}

function withKnownSong({ installedSong, known }: { installedSong: InstalledSong; known: KnownSong | undefined }): InstalledSong {
  return known ? { ...installedSong, known } : installedSong;
}
