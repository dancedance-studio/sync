import { isGeneratedSongActivityEvent, type ActivityLogEvent } from '../generators/generated-song-activity';
import type { KnownSong } from './known-song';
import { WITHHELD_VERSION } from './player-version';
import { getSongVersionWords } from './version-words';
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
 * The one change to a saved line: a version the team removed loses its maker and label there too. Lines that named
 * nobody stay as they are.
 */
export function withRemovedVersionsForgotten({ events, removedSongIds }: { events: readonly ActivityLogEvent[]; removedSongIds: ReadonlySet<string> }): ActivityLogEvent[] {
  return events.map((event) => {
    if (isGeneratedSongActivityEvent(event) || !event.song || event.song.makerName === null || !removedSongIds.has(event.librarySongId)) return event;
    return { ...event, song: { ...event.song, makerName: WITHHELD_VERSION.maker.name, labelText: null } };
  });
}
