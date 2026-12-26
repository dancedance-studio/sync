/** Made-up data for a sync that went wrong, for the preview. The Activity lines come from the real builder. */
import type { ActivityLogEvent, NotSyncedSong } from '@dancedance/sync-core';
import type { FinishedSyncFailureView } from '../progress/judgment-flash';
import type { ActivityEntryView, PartyFolderView, SongFailureView, SongRowView } from '../sync-ui-types';
import { buildActivityEntries } from '../views/build-sync-views';
import { getSongFailureNoteOrNull } from '../faults/sync-fault-words';
import { FAKE_PARTY_FOLDERS, FAKE_SONG_ROWS } from './fake-sync-data';

const FAILURES: readonly SongFailureView[] = [{ reason: 'no-answer', isInGame: true }, { reason: 'our-error', isInGame: false }, { reason: 'disk-full', isInGame: true }, { reason: 'game-open', isInGame: true }, { reason: 'file-in-use', isInGame: false }];
const NIGHT_DRIVE: NotSyncedSong = { librarySongId: 'night-drive', folderPath: ['superstep', 'Night Drive'], isInGame: true, song: { title: 'Night Drive', makerName: '@mika_steps', labelText: 'calm' } };
const LOW_TIDE: NotSyncedSong = { librarySongId: 'low-tide', folderPath: ['superstep', 'Low Tide'], isInGame: false, song: { title: 'Low Tide', makerName: null, labelText: null } };
const GLASS_COAST: NotSyncedSong = { librarySongId: 'glass-coast', folderPath: ['superstep', 'Glass Coast'], isInGame: true };
const TEN_SONGS = ['Glass Coast', 'Paper Planes Club', 'Sky Rails', 'Pulse Garden', 'Afterimage', 'Neon Overdrive', 'Slow Motion Comet', 'Harbor Lights'].map((title): NotSyncedSong => ({ librarySongId: title, folderPath: ['superstep', title], isInGame: true }));

const EVENTS: readonly ActivityLogEvent[] = [
  { kind: 'library-not-read', at: '2026-10-23T09:10:00Z', reason: 'our-error', isTryingByItself: true },
  { kind: 'library-not-read', at: '2026-10-23T10:20:00Z', reason: 'no-answer', isTryingByItself: true },
  { kind: 'songs-not-synced', at: '2026-10-23T11:30:00Z', reason: 'no-answer', songs: [NIGHT_DRIVE, ...TEN_SONGS, LOW_TIDE] },
  { kind: 'songs-not-synced', at: '2026-10-23T12:40:00Z', reason: 'our-error', songs: [LOW_TIDE] },
  { kind: 'songs-not-synced', at: '2026-10-23T13:50:00Z', reason: 'no-answer', songs: [NIGHT_DRIVE] },
  { kind: 'songs-not-synced', at: '2026-10-23T14:10:00Z', reason: 'our-error', songs: [NIGHT_DRIVE, GLASS_COAST, LOW_TIDE] },
  { kind: 'failed', at: '2026-10-23T14:20:00Z', librarySongId: 'glass-coast', folderPath: ['superstep', 'Glass Coast'], failure: 'locked', message: 'StepMania is open. Close it, then try again.' },
  { kind: 'failed', at: '2026-10-23T14:30:00Z', librarySongId: 'low-tide', folderPath: ['superstep', 'Low Tide'], failure: 'disk-full', message: 'Your disk is full. Free up space on C:, then try again.' },
];

/** The first songs couldn't sync, each for another reason. */
export const FAKE_FAILED_SONG_ROWS: readonly SongRowView[] = FAKE_SONG_ROWS.map((row, index) => {
  const failure = FAILURES[index];
  return failure ? { ...row, status: 'could-not-sync', failure, note: getSongFailureNoteOrNull(failure.reason) } : row;
});

export const FAKE_FAULT_ACTIVITY_ENTRIES: readonly ActivityEntryView[] = buildActivityEntries({ events: EVENTS, librarySongs: [], shouldNameMakers: true });

/** One list with one copy that keeps the player's steps, and one with two. */
export const FAKE_PARTY_FOLDERS_WITH_OWN_STEPS: readonly PartyFolderView[] = FAKE_PARTY_FOLDERS.map((partyFolder, index) => ({
  ...partyFolder,
  songsWithOwnSteps: [{ librarySongId: 'night-drive', title: 'Night Drive' }, { librarySongId: 'low-tide', title: 'Low Tide' }].slice(0, index + 1),
}));

export const FAKE_FINISHED_SYNC_FAILURES: readonly FinishedSyncFailureView[] = [
  { reason: 'no-answer', failedSongCount: 10, otherSongCount: null, hasSongsInGame: true },
  { reason: 'our-error', failedSongCount: 10, otherSongCount: null, hasSongsInGame: true },
  { reason: 'our-error', failedSongCount: 4, otherSongCount: 19, hasSongsInGame: true },
  { reason: null, failedSongCount: 4, otherSongCount: 19, hasSongsInGame: true },
  { reason: 'our-error', failedSongCount: 1, failedSongTitle: 'Night Drive', otherSongCount: 19, hasSongsInGame: true },
  { reason: 'our-error', failedSongCount: 1, failedSongTitle: 'Night Drive', otherSongCount: 1, hasSongsInGame: true },
];
