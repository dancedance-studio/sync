/** What the screens say when a sync goes wrong; the website and the desktop app use the same words. */
import { SYNC_FAULT_MESSAGES, type SongFailureReason, type SyncFaultReason } from '@dancedance/sync-core';

export const SYNC_FAULT_TITLES: Readonly<Record<SyncFaultReason, string>> = { 'no-answer': 'Couldn’t reach superstep', 'our-error': 'superstep had an error' };
export const SYNC_FAULT_ADVICE: Readonly<Record<SyncFaultReason, string>> = { 'no-answer': 'Maybe your internet is off.', 'our-error': 'It’s not your internet.' };
export const SONGS_STAY_TEXT = 'Your songs stay in the game.';
/** Only true where Sync runs in the background and the player didn't pause it. */
export const TRYING_BY_ITSELF_TEXT = 'We try again by ourselves.';

const SONG_FAILURE_NOTES: Readonly<Record<SongFailureReason, string | null>> = { 'no-answer': 'No connection', 'our-error': 'Our error', 'disk-full': 'Disk is full', 'file-in-use': 'File is in use', 'game-open': 'Game is open', 'other': null };

/** The second line of a "Couldn’t sync" row; null for a problem that only the Activity explains. */
export function getSongFailureNoteOrNull(reason: SongFailureReason): string | null {
  return SONG_FAILURE_NOTES[reason];
}

/** What the game has of a song that couldn't sync, for a list whose title already says the reason. */
export function getFailedSongStateText({ isInGame }: { isInGame: boolean }): string {
  return isInGame ? 'The old steps stay' : 'Not in your game yet';
}

/** The title over a group of songs that couldn't sync: "10 couldn’t sync". */
export function getFailedSongsGroupTitle(failedSongCount: number): string {
  return `${String(failedSongCount)} couldn’t sync`;
}

/** The line under that title; null when superstep isn't the reason. */
export function getFailedSongsGroupReasonOrNull(reason: SyncFaultReason | null): string | null {
  return reason === null ? null : SYNC_FAULT_MESSAGES[reason];
}

/** "Couldn’t sync 10 songs". */
export function getFailedSongsTitle(failedSongCount: number): string {
  return `Couldn’t sync ${String(failedSongCount)} ${failedSongCount === 1 ? 'song' : 'songs'}`;
}
