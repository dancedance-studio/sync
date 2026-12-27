import type { ActivityLogEvent } from '../generators/generated-song-activity';
import type { SyncFaultReason } from '../network/sync-fault-reason';
import type { ActivitySong } from '../song-versions/activity-song';
import type { ActivityEvent } from '../writing/sync-executor';

/** A song inside a SongsNotSyncedEvent. */
export interface NotSyncedSong {
  librarySongId: string;
  /** Where it is or was going; empty when Sync didn't get that far. */
  folderPath: readonly string[];
  /** The steps from before are in the game; false for a new song. */
  isInGame: boolean;
  song?: ActivitySong;
}

/** All songs one sync couldn't bring for the same reason: one line, so an outage doesn't fill the Activity. */
export interface SongsNotSyncedEvent {
  kind: 'songs-not-synced';
  at: string;
  reason: SyncFaultReason;
  songs: NotSyncedSong[];
}

/** superstep couldn't be read at all, from this time until the next sync that worked. */
export interface LibraryNotReadEvent {
  kind: 'library-not-read';
  at: string;
  reason: SyncFaultReason;
  /** Whether Sync was trying again by itself then (the player hadn't paused it). */
  isTryingByItself: boolean;
}

type FaultEvent = ActivityEvent & { reason: SyncFaultReason };

/**
 * The Activity with one sync's events added: songs that failed for superstep's answer become one line for each reason,
 * and none when the newest such line already says the same.
 */
export function withSyncActivity({ activity, events }: { activity: readonly ActivityLogEvent[]; events: readonly ActivityEvent[] }): ActivityLogEvent[] {
  const faultEvents = events.filter(isFaultEvent);
  const newActivity = [...activity, ...events.filter((event) => !isFaultEvent(event))];
  const reasons = [...new Set(faultEvents.map((event) => event.reason))];
  const notSyncedEvents = reasons.map((reason) => buildSongsNotSyncedEvent({ reason, events: faultEvents.filter((event) => event.reason === reason) }));
  return [...newActivity, ...notSyncedEvents.filter((event) => !isAlreadyTold({ activity: newActivity, event }))];
}

/** The Activity with a line about superstep not being there, once for each reason until a sync works again (lastSyncAt). */
export function withLibraryNotRead({ activity, event, lastSyncAt }: { activity: readonly ActivityLogEvent[]; event: LibraryNotReadEvent; lastSyncAt: string | null }): ActivityLogEvent[] {
  const isTold = activity.some((saved) => saved.kind === 'library-not-read' && saved.reason === event.reason && (lastSyncAt === null || saved.at > lastSyncAt));
  return isTold ? [...activity] : [...activity, event];
}

function isFaultEvent(event: ActivityEvent): event is FaultEvent {
  return event.kind === 'failed' && event.reason !== undefined;
}

/** A song counts once; when one of its copies is in the game, its line says so. */
function buildSongsNotSyncedEvent({ reason, events }: { reason: SyncFaultReason; events: readonly FaultEvent[] }): SongsNotSyncedEvent {
  const songsById = new Map<string, NotSyncedSong>();
  for (const { librarySongId, folderPath, isInGame, song } of events) {
    if (songsById.has(librarySongId) && isInGame !== true) continue;
    songsById.set(librarySongId, { librarySongId, folderPath, isInGame: isInGame === true, ...(song ? { song } : {}) });
  }
  return { kind: 'songs-not-synced', at: events.at(-1)?.at ?? '', reason, songs: [...songsById.values()] };
}

/** A song that synced after the saved line failed anew, so the line is no longer about the same failure. */
function isAlreadyTold({ activity, event }: { activity: readonly ActivityLogEvent[]; event: SongsNotSyncedEvent }): boolean {
  const newestIndex = activity.findLastIndex((saved) => saved.kind === 'songs-not-synced' && saved.reason === event.reason);
  const newest = activity[newestIndex];
  if (newest?.kind !== 'songs-not-synced') return false;
  const songIds = new Set(event.songs.map((song) => song.librarySongId));
  const isSameSongs = newest.songs.length === songIds.size && newest.songs.every((song) => songIds.has(song.librarySongId));
  const hasSyncedSince = activity.slice(newestIndex).some((saved) => (saved.kind === 'added' || saved.kind === 'updated' || saved.kind === 'moved') && songIds.has(saved.librarySongId));
  return isSameSongs && !hasSyncedSince;
}
