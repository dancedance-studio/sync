import type { ActivityLogEvent } from '../generators/generated-song-activity';
import type { KnownSong } from './known-song';
import { WITHHELD_VERSION } from './player-version';
import { getSongVersionWords } from './version-words';
import type { VersionWithdrawal } from './version-withdrawal';
import type { VersionsInGame } from './versions-in-game';

/** The song as an Activity line names it, saved when it happened so that the line never changes. */
export interface ActivitySong {
  title: string;
  /** Stands after "by "; null when nobody was named. */
  makerName: string | null;
  /** The label, or the site's number, for example "#2". The ladder step is left out: it changes later. */
  labelText: string | null;
}

/** null when Sync knows nothing about the song: the line then goes by the folder's name, as it always did. */
export function buildActivitySongOrNull({ librarySongId, song, folderName, versionsInGame }: { librarySongId: string; song: KnownSong | undefined; folderName: string | undefined; versionsInGame: VersionsInGame }): ActivitySong | null {
  const title = song?.title ?? folderName;
  if (!song || title === undefined) return null;
  const { makerName, labelText } = getSongVersionWords({ librarySongId, song, versionsInGame });
  return { title, makerName, labelText };
}

/**
 * The one change to a saved line: a version the team removed for good loses its maker and label there too, and so does
 * one that may be removed. A hidden version can come back, so its lines stay, as do lines that named nobody.
 */
export function withRemovedVersionsForgotten({ events, withdrawalsBySongId }: { events: readonly ActivityLogEvent[]; withdrawalsBySongId: ReadonlyMap<string, VersionWithdrawal> }): ActivityLogEvent[] {
  return events.map((event) => {
    if (event.kind === 'songs-not-synced') return { ...event, songs: event.songs.map((notSyncedSong) => withRemovedVersionForgotten({ line: notSyncedSong, withdrawalsBySongId })) };
    if (event.kind === 'library-not-read' || event.kind === 'generated-song') return event;
    return withRemovedVersionForgotten({ line: event, withdrawalsBySongId });
  });
}

function withRemovedVersionForgotten<Line extends { librarySongId: string; song?: ActivitySong }>({ line, withdrawalsBySongId }: { line: Line; withdrawalsBySongId: ReadonlyMap<string, VersionWithdrawal> }): Line {
  if (!line.song || line.song.makerName === null) return line;
  const withdrawal = withdrawalsBySongId.get(line.librarySongId);
  if (withdrawal === undefined || withdrawal === 'hidden') return line;
  return { ...line, song: { ...line.song, makerName: WITHHELD_VERSION.maker.name, labelText: null } };
}
