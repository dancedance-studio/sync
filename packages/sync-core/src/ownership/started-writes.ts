import type { InstalledSong, InstalledSongsRecord } from './installed-songs';
import type { PartyFolder } from './party-folders';

/**
 * A change to one song folder that Sync noted in its record just before making it. The note goes when the change is in
 * the record; one that is still there at the next sync means Sync was ended, or failed, in the middle.
 */
export interface StartedWrite {
  installId: string;
  /** The group the song goes in; a new song's hidden folder is written there first (getTemporaryFolderPath). */
  groupName: string;
  /** The song as the record will hold it; null while the files of a new song are still being written. */
  installedSong: InstalledSong | null;
  /** The party list's folder the copy belongs to; null for the layout's copy. */
  partyFolder: Omit<PartyFolder, 'installedSongs'> | null;
}

/** Records written before Sync noted them have none. */
export function getStartedWrites(record: InstalledSongsRecord): readonly StartedWrite[] {
  return record.startedWrites ?? [];
}

export function withStartedWrites({ record, startedWrites }: { record: InstalledSongsRecord; startedWrites: readonly StartedWrite[] }): InstalledSongsRecord {
  if (startedWrites.length === 0 && record.startedWrites === undefined) return record;
  return { ...record, startedWrites: startedWrites.length === 0 ? undefined : startedWrites };
}
