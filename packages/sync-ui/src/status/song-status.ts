import type { IconName } from '../icons/icon';
import type { SongAction, SongRowStatus } from '../sync-ui-types';

export interface SongStatusDisplay {
  label: string;
  iconName: IconName;
  meaning: string;
}

export const SONG_STATUS_DISPLAYS: Readonly<Record<SongRowStatus, SongStatusDisplay>> = {
  'synced': { label: 'Synced', iconName: 'check', meaning: 'In your game, lined up.' },
  'syncing': { label: 'Syncing…', iconName: 'spin', meaning: 'Working now.' },
  'could-not-sync': { label: 'Couldn’t sync', iconName: 'close', meaning: 'Next try: on your next sync.' },
  'needs-audio': { label: 'Needs audio', iconName: 'note', meaning: 'No audio found.' },
  'different-edit': { label: 'Different edit', iconName: 'wave', meaning: 'Your file is another version, like a radio edit.' },
  'update-available': { label: 'Update available', iconName: 'up', meaning: 'Better chart ready.' },
  'you-edited-this': { label: 'You edited this', iconName: 'pencil', meaning: 'Your edits are kept. We won’t overwrite them.' },
  'removed-from-library': { label: 'Removed from library', iconName: 'archive', meaning: 'Gone from your library.' },
};

/** Every status, in the order the chips are explained. */
export const SONG_STATUSES: readonly SongRowStatus[] = ['synced', 'syncing', 'could-not-sync', 'needs-audio', 'different-edit', 'update-available', 'you-edited-this', 'removed-from-library'];

/** "Syncing…" has no counter: it only lasts while a sync runs. "Couldn’t sync" has one only when a song couldn't. */
export const COUNTED_SONG_STATUSES: readonly SongRowStatus[] = ['synced', 'could-not-sync', 'needs-audio', 'different-edit', 'update-available', 'you-edited-this', 'removed-from-library'];

/** Statuses that wait on the player, for the end-of-sync judgment and the tray. */
export const NEEDS_YOU_STATUSES: ReadonlySet<SongRowStatus> = new Set(['needs-audio', 'different-edit', 'you-edited-this', 'removed-from-library']);

export const SONG_ACTION_LABELS: Readonly<Record<SongAction, string>> = {
  'sync': 'Sync',
  'choose-audio': 'Choose audio…',
  'use-different-file': 'Use a different file…',
  'update': 'Update now',
  'keep-mine': 'Keep mine',
  'replace-with-dancedance': 'Use library version',
  'remove-from-game': 'Remove from game',
  'keep-in-game': 'Keep',
};

const STATUS_ACTIONS_BY_STATUS: Readonly<Record<SongRowStatus, readonly SongAction[]>> = {
  'synced': [],
  'syncing': [],
  'could-not-sync': ['sync'],
  'needs-audio': ['choose-audio'],
  'different-edit': ['use-different-file'],
  'update-available': ['update'],
  'you-edited-this': ['keep-mine', 'replace-with-dancedance'],
  'removed-from-library': ['remove-from-game', 'keep-in-game'],
};

export function getSongStatusActions(status: SongRowStatus): readonly SongAction[] {
  return STATUS_ACTIONS_BY_STATUS[status];
}

/** The words on a row's button: syncing a song that couldn't sync is trying again. */
export function getStatusActionLabel({ status, action }: { status: SongRowStatus; action: SongAction }): string {
  return status === 'could-not-sync' && action === 'sync' ? 'Try again' : SONG_ACTION_LABELS[action];
}

export function getStatusToneClassName(status: SongRowStatus): string {
  return `sv-sync-tone--${status}`;
}
