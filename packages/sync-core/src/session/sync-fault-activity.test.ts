import { describe, expect, it } from 'vitest';
import type { ActivityLogEvent } from '../generators/generated-song-activity';
import type { SyncFaultReason } from '../network/sync-fault-reason';
import { withRemovedVersionsForgotten } from '../song-versions/activity-song';
import type { ActivityEvent } from '../writing/sync-executor';
import { withLibraryNotRead, withSyncActivity } from './sync-fault-activity';

const SONG_IDS = Array.from({ length: 10 }, (_unused, index) => `song_${String(index + 1)}`);
/** As an older Sync saved them. */
const OLD_ACTIVITY: ActivityLogEvent[] = [
  { librarySongId: 'song_1', kind: 'added', at: '2026-12-20T10:00:00Z', folderPath: ['superstep', 'Night Drive'] },
  { librarySongId: 'song_1', kind: 'failed', at: '2026-12-21T10:00:00Z', folderPath: ['superstep', 'Night Drive'], failure: 'download-failed', message: 'The steps couldn’t be downloaded.' },
];

function buildFailure({ librarySongId, reason = 'no-answer', at = '2026-12-26T10:00:00Z', partyListId }: { librarySongId: string; reason?: SyncFaultReason; at?: string; partyListId?: string }): ActivityEvent {
  return { librarySongId, kind: 'failed', at, folderPath: ['superstep', librarySongId], failure: 'download-failed', message: 'A sentence.', reason, isInGame: true, ...(partyListId === undefined ? {} : { partyListId }) };
}

describe('songs that couldn’t sync, in the Activity', () => {
  it('stand in one entry for one sync and reason, with the names inside', () => {
    const activity = withSyncActivity({ activity: OLD_ACTIVITY, events: SONG_IDS.map((librarySongId) => buildFailure({ librarySongId })) });
    expect(activity.slice(0, 2)).toEqual(OLD_ACTIVITY);
    expect(activity.slice(2)).toEqual([{ kind: 'songs-not-synced', at: '2026-12-26T10:00:00Z', reason: 'no-answer', songs: SONG_IDS.map((librarySongId) => ({ librarySongId, folderPath: ['superstep', librarySongId], isInGame: true })) }]);
  });

  it('get one entry for each reason, and every other line stays its own', () => {
    const diskFull: ActivityEvent = { librarySongId: 'song_3', kind: 'failed', at: '2026-12-26T10:00:00Z', folderPath: ['superstep', 'Low Tide'], failure: 'disk-full', message: 'Your disk is full.' };
    const added: ActivityEvent = { librarySongId: 'song_4', kind: 'added', at: '2026-12-26T10:00:00Z', folderPath: ['superstep', 'Glass Coast'] };
    const activity = withSyncActivity({ activity: [], events: [buildFailure({ librarySongId: 'song_1' }), diskFull, buildFailure({ librarySongId: 'song_2', reason: 'our-error' }), added] });
    expect(activity.map((event) => (event.kind === 'songs-not-synced' ? [event.reason, event.songs.map((song) => song.librarySongId)] : event.kind))).toEqual(['failed', 'added', ['no-answer', ['song_1']], ['our-error', ['song_2']]]);
  });

  it('count a song once, also when its copy in a party list failed too', () => {
    const activity = withSyncActivity({ activity: [], events: [{ ...buildFailure({ librarySongId: 'song_1', partyListId: 'party' }), isInGame: false }, buildFailure({ librarySongId: 'song_1' })] });
    expect(activity).toMatchObject([{ songs: [{ librarySongId: 'song_1', isInGame: true }] }]);
  });

  it('get no second entry while the same songs fail for the same reason', () => {
    const first = withSyncActivity({ activity: [], events: ['song_1', 'song_2'].map((librarySongId) => buildFailure({ librarySongId })) });
    const again = ['song_2', 'song_1'].map((librarySongId) => buildFailure({ librarySongId, at: '2026-12-26T10:15:00Z' }));
    expect(withSyncActivity({ activity: first, events: again })).toEqual(first);
    expect(withSyncActivity({ activity: first, events: again.slice(1) })).toHaveLength(2);
    expect(withSyncActivity({ activity: first, events: [buildFailure({ librarySongId: 'song_1', reason: 'our-error' })] })).toHaveLength(2);
  });

  it('get a new entry when one of them had synced in between', () => {
    const failed = withSyncActivity({ activity: [], events: [buildFailure({ librarySongId: 'song_1' })] });
    const updated: ActivityEvent = { librarySongId: 'song_1', kind: 'updated', at: '2026-12-26T11:00:00Z', folderPath: ['superstep', 'Night Drive'] };
    const later = withSyncActivity({ activity: withSyncActivity({ activity: failed, events: [updated] }), events: [buildFailure({ librarySongId: 'song_1', at: '2026-12-26T12:00:00Z' })] });
    expect(later.map((event) => event.kind)).toEqual(['songs-not-synced', 'updated', 'songs-not-synced']);
  });

  it('forget the maker of a version the team removed, inside the entry too', () => {
    const song = { title: 'Night Drive', makerName: '@mika_steps', labelText: 'calm' };
    const activity = withSyncActivity({ activity: [], events: [{ ...buildFailure({ librarySongId: 'song_1' }), song }, { ...buildFailure({ librarySongId: 'song_2' }), song }] });
    const [event] = withRemovedVersionsForgotten({ events: activity, withdrawalsBySongId: new Map([['song_1', 'removed-for-good']]) });
    if (event?.kind !== 'songs-not-synced') throw new Error('The entry is gone.');
    expect(event.songs.map((failedSong) => failedSong.song?.labelText)).toEqual([null, 'calm']);
    expect(event.songs[0]?.song?.makerName).not.toBe('@mika_steps');
  });
});

describe('a library that couldn’t be read, in the Activity', () => {
  const LAST_SYNC = '2026-12-26T09:00:00Z';
  const add = ({ activity, at, reason = 'no-answer', lastSyncAt = LAST_SYNC }: { activity: ActivityLogEvent[]; at: string; reason?: SyncFaultReason; lastSyncAt?: string | null }) => withLibraryNotRead({ activity, event: { kind: 'library-not-read', at, reason, isTryingByItself: true }, lastSyncAt });

  it('gets one entry for the whole time, however often Sync tries', () => {
    let activity = add({ activity: OLD_ACTIVITY, at: '2026-12-26T09:15:00Z' });
    for (const minute of [30, 45, 59]) activity = add({ activity, at: `2026-12-26T09:${String(minute)}:00Z` });
    expect(activity.slice(2)).toEqual([{ kind: 'library-not-read', at: '2026-12-26T09:15:00Z', reason: 'no-answer', isTryingByItself: true }]);
  });

  it('gets one for each reason, also when they take turns', () => {
    const first = add({ activity: [], at: '2026-12-26T09:15:00Z' });
    const second = add({ activity: first, at: '2026-12-26T09:30:00Z', reason: 'our-error' });
    expect(second).toHaveLength(2);
    expect(add({ activity: second, at: '2026-12-26T09:45:00Z' })).toHaveLength(2);
  });

  it('gets a new one after a sync that worked, and one when no sync ever worked', () => {
    const first = add({ activity: [], at: '2026-12-26T09:15:00Z', lastSyncAt: null });
    expect(add({ activity: first, at: '2026-12-26T09:30:00Z', lastSyncAt: null })).toHaveLength(1);
    expect(add({ activity: first, at: '2026-12-26T12:00:00Z', lastSyncAt: '2026-12-26T11:00:00Z' })).toHaveLength(2);
  });
});
