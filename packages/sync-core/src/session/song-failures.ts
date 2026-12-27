import type { SyncFaultReason } from '../network/sync-fault-reason';
import type { SongPlan, SyncPlan } from '../planner/sync-plan-types';
import type { SongWriteFailure } from '../writing/song-write-error';
import type { ActivityEvent } from '../writing/sync-executor';

/**
 * 'game-open': a file was in use and the game runs; only the desktop app can see that, so a sync itself always says
 * 'file-in-use'. 'other': none of these; the song's Activity line says what it was.
 */
export type SongFailureReason = SyncFaultReason | 'disk-full' | 'file-in-use' | 'game-open' | 'other';

const REASONS_BY_WRITE_FAILURE: Partial<Record<SongWriteFailure, SongFailureReason>> = { 'disk-full': 'disk-full', 'locked': 'file-in-use' };

/** A copy a sync left undone. It stands beside the plan, whose status names superstep also gets, and knows no others. */
export interface SongFailure {
  librarySongId: string;
  /** The party list whose copy it is; null for the copy in the folder layout. */
  partyListId: string | null;
  reason: SongFailureReason;
}

/**
 * Every copy that still has work left after the sync. A song whose steps the player edited meanwhile isn't one: its row
 * asks what to do. unansweredSongIds: new songs whose sound superstep gave an error for, which the plan only knows as
 * songs without audio.
 */
export function getSongFailures({ events, finalPlan, unansweredSongIds }: { events: readonly ActivityEvent[]; finalPlan: SyncPlan; unansweredSongIds: ReadonlySet<string> }): SongFailure[] {
  const getFailures = ({ songPlans, partyListId }: { songPlans: readonly SongPlan[]; partyListId: string | null }): SongFailure[] => songPlans.flatMap(({ librarySongId, status }) => {
    if (status === 'needs-audio' && unansweredSongIds.has(librarySongId)) return [{ librarySongId, partyListId, reason: 'our-error' }];
    if (status !== 'syncing') return [];
    const failedEvent = events.find((event) => event.kind === 'failed' && event.librarySongId === librarySongId && (event.partyListId ?? null) === partyListId);
    return [{ librarySongId, partyListId, reason: getFailureReason(failedEvent) }];
  });
  return [
    ...getFailures({ songPlans: finalPlan.songPlans, partyListId: null }),
    ...(finalPlan.partyFolderPlans ?? []).flatMap(({ songPlans, partyListId }) => getFailures({ songPlans, partyListId })),
  ];
}

function getFailureReason(failedEvent: ActivityEvent | undefined): SongFailureReason {
  if (failedEvent?.reason !== undefined) return failedEvent.reason;
  return (failedEvent?.failure && REASONS_BY_WRITE_FAILURE[failedEvent.failure]) ?? 'other';
}
