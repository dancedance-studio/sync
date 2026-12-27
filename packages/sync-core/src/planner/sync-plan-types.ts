import type { SongFolderFacts } from '../layout/folder-layout';
import type { SongsPath } from '../songs-folder/songs-path';

/** A song in the player's library on superstep, as Sync needs it. */
export interface LibrarySong extends SongFolderFacts {
  /** Changes whenever the song's steps change on superstep. */
  chartVersion: string;
  /**
   * Set for a song of a party list that superstep hides from now on: it has no files to give any more, but the song
   * stays in the list so that copies already in games stay too. Sites from before this mark leave it out.
   */
  hidden?: HiddenSongMark | null;
}

export interface HiddenSongMark {
  /** superstep's own sentence for the player about why; empty when it sent none. */
  message: string;
}

/** What the audio search found for one song (tasks 6 and 7 produce this). */
export type AudioMatch =
  /** videoSourceId: the song's video from the same source as the music, so it shares the music's timing. */
  | { kind: 'matched'; sourceId: string; shiftSeconds: number; videoSourceId?: string | null }
  | { kind: 'different-edit'; sourceId: string }
  | { kind: 'not-found'; isWaitingForAddon: boolean };

/** One clear status per song, as the status chips show it. */
export type SongSyncStatus = 'synced' | 'syncing' | 'needs-audio' | 'different-edit' | 'update-available' | 'you-edited-this' | 'removed-from-library';

/**
 * seenStepsKey: the folder's steps as the plan saw them, set when they weren't exactly what Sync wrote. An action
 * replaces, moves or removes only those steps or Sync's own; what the player changed since then stays.
 */
export type SyncAction =
  | { kind: 'add'; librarySongId: string; to: SongsPath; chartVersion: string; audio: { sourceId: string; shiftSeconds: number; videoSourceId: string | null } }
  | { kind: 'update'; librarySongId: string; at: SongsPath; chartVersion: string; seenStepsKey?: string }
  | { kind: 'move'; librarySongId: string; from: SongsPath; to: SongsPath; seenStepsKey?: string }
  | { kind: 'remove'; librarySongId: string; at: SongsPath; seenStepsKey?: string }
  /** Drops the record of a folder that is gone or no longer ours; touches nothing on disk. */
  | { kind: 'forget'; librarySongId: string };

export interface SongPlan {
  librarySongId: string;
  status: SongSyncStatus;
  /** In order; an empty list when nothing needs doing (or the player must choose first). */
  actions: SyncAction[];
  isWaitingForAddon: boolean;
  /** The song left the library and the player chose "Keep", so nothing waits for them (isSettledSongPlan). */
  isKeptInGame?: boolean;
  /** The steps the player's press was about, when the game has others by now: the press no longer counts (getOpenChoices). */
  outdatedStepsKey?: string;
}

export interface SyncPlan {
  songPlans: SongPlan[];
  /** Record clean-up for songs that are neither in the library nor in the game any more. */
  forgetActions: SyncAction[];
  /** The party lists' folders, list by list; missing from plans made without party lists. */
  partyFolderPlans?: PartyFolderPlan[];
}

/** A party list the player syncs, as the planner needs it. */
export interface PartyListToSync {
  partyListId: string;
  name: string;
  /** "Party - <name>" from the site, before Sync's own name cleaning (getPartyFolderBaseName). */
  gameFolderName: string;
  /** The list's ready songs, in its order. */
  songs: readonly LibrarySong[];
}

/** One party folder: copies of the list's songs, whatever the folder layout. */
export interface PartyFolderPlan {
  partyListId: string;
  listName: string;
  baseName: string;
  /** Where the copies go; for a list that is gone, the folder they are removed from. */
  groupName: string;
  /** False once the list ended, was deleted or the player stopped syncing it: every copy Sync wrote is removed. */
  isSynced: boolean;
  /** One per copy, keyed by the song like the layout's plans; a song may also have a plan of its own there. */
  songPlans: SongPlan[];
  forgetActions: SyncAction[];
}

/** What the player chose on a song's row; nothing chosen means the safe default. */
export interface PlayerChoices {
  /**
   * For "You edited this": replace their edits with superstep's steps. Default: keep theirs. It counts only for the
   * layout's copy, and only while that copy is edited; party lists' copies have partyStepsKeysByListId.
   */
  replaceEditedSongIds: ReadonlySet<string>;
  /** For "Removed from library": remove it from the game. Default: keep it. */
  removeFromGameSongIds: ReadonlySet<string>;
  /** For "Removed from library": keep it and stop asking. Missing: nobody chose "Keep" yet. */
  keepInGameSongIds?: ReadonlySet<string>;
  /** For "Update available" when automatic updates are off. */
  updateSongIds: ReadonlySet<string>;
  /**
   * The steps (InstalledSongCheck.stepsKey) that were in the game when the player pressed "replace" or "remove", by
   * song; the press counts for those only. A song without one: runSync takes the steps at the start of the sync.
   */
  stepsKeysBySongId?: ReadonlyMap<string, string>;
  /**
   * "Use library version" on a party list's copy: by list, the songs it was pressed for, with the steps the copy had
   * then. It counts for that one copy and those steps only, never for the song's copy elsewhere.
   */
  partyStepsKeysByListId?: ReadonlyMap<string, ReadonlyMap<string, string>>;
}
