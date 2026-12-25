import type { LibrarySongDetails } from '../dancedance-api/dancedance-api-types';
import type { InstalledSong, InstalledSongsRecord } from '../ownership/installed-songs';
import { WITHHELD_VERSION, type SongVersionFields } from './player-version';
import type { VersionWithdrawal } from './version-withdrawal';

/**
 * What superstep last said about a song that is in the game, for when it sends the song no more or can't be reached.
 * The title and artist are missing for a song Sync only knows to be removed.
 */
export interface KnownSong extends SongVersionFields {
  title?: string;
  artist?: string;
  levels?: readonly (number | null)[];
  /** Set for a version the team hid or removed: the question before removing it says why it can't be downloaded. */
  withdrawal?: VersionWithdrawal;
}

/** One sync's answer from superstep about the player's songs. */
export interface SongsAnswer {
  librarySongs: readonly LibrarySongDetails[];
  /** The songs of the synced party lists; null when superstep didn't say. */
  partySongs: readonly LibrarySongDetails[] | null;
  withdrawalsBySongId: ReadonlyMap<string, VersionWithdrawal>;
  /** False when superstep didn't answer which versions the team hid or removed. */
  wasWithdrawnListSent: boolean;
}

export function buildKnownSong({ title, artist, levels, songPageId, playerVersion }: LibrarySongDetails): KnownSong {
  return { title, artist, levels, ...(songPageId === undefined ? {} : { songPageId }), ...(playerVersion === undefined ? {} : { playerVersion }) };
}

/** The maker or the label can be the reason the team hid or removed a version, so the list and the record keep neither. */
export function withoutWithdrawnMakers<Song extends SongVersionFields & { librarySongId: string }>({ songs, withdrawalsBySongId }: { songs: readonly Song[]; withdrawalsBySongId: ReadonlyMap<string, VersionWithdrawal> }): Song[] {
  return songs.map((song) => (withdrawalsBySongId.has(song.librarySongId) ? { ...song, playerVersion: WITHHELD_VERSION } : song));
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
  const withdrawal = answer.withdrawalsBySongId.get(librarySongId);
  if (withdrawal) return { ...known, ...sentSong, playerVersion: WITHHELD_VERSION, withdrawal };
  if (sentSong) return sentSong;
  // The team shows it again, but the player no longer has it in the library: superstep sends nothing more about it.
  if (known?.withdrawal === 'hidden' && answer.wasWithdrawnListSent) return { ...known, withdrawal: 'unknown' };
  // The song may still be in a party list that superstep didn't send this time.
  if (!known?.playerVersion || answer.partySongs === null) return known;
  return { ...known, playerVersion: { ...known.playerVersion, ladderStatus: null } };
}

function withKnownSong({ installedSong, known }: { installedSong: InstalledSong; known: KnownSong | undefined }): InstalledSong {
  return known ? { ...installedSong, known } : installedSong;
}
