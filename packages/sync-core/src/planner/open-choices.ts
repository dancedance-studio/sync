import type { PlayerChoices, SongPlan, SyncPlan } from './sync-plan-types';

/**
 * The choices that still wait after a sync, for the website or the app to remember until the next one; `finalPlan` is
 * the sync's own (SyncOutcome.finalPlan). A choice answers one question about one copy, so it goes as soon as that
 * question is gone: a remembered "Use library version" would otherwise overwrite edits the player makes later.
 */
export function getOpenChoices({ choices, finalPlan }: { choices: PlayerChoices; finalPlan: SyncPlan }): PlayerChoices {
  const songPlansById = new Map(finalPlan.songPlans.map((songPlan) => [songPlan.librarySongId, songPlan]));
  const getOpenIds = (ids: ReadonlySet<string>, isOpen: (songPlan: SongPlan) => boolean): Set<string> => new Set([...ids].filter((id) => {
    const songPlan = songPlansById.get(id);
    return songPlan !== undefined && isOpen(songPlan);
  }));
  return {
    replaceEditedSongIds: getOpenIds(choices.replaceEditedSongIds, isWaitingToReplaceEdits),
    removeFromGameSongIds: getOpenIds(choices.removeFromGameSongIds, hasLeftTheLibrary),
    // "Keep" lasts while the song is out of the library. Should it come back and leave again, Sync asks again.
    keepInGameSongIds: getOpenIds(choices.keepInGameSongIds ?? new Set(), hasLeftTheLibrary),
    updateSongIds: getOpenIds(choices.updateSongIds, (songPlan) => songPlan.status !== 'synced'),
  };
}

/** Nothing left to do for this song, for Sync or for the player. */
export function isSettledSongPlan(songPlan: SongPlan): boolean {
  return songPlan.status === 'synced' || songPlan.isKeptInGame === true;
}

/** Still "Syncing…" after the sync means the write failed, so the next sync tries again. */
function isWaitingToReplaceEdits(songPlan: SongPlan): boolean {
  return songPlan.status === 'you-edited-this' || songPlan.status === 'syncing';
}

/** A song in the library has nothing to remove; a choice kept for it would delete the copy the day the song leaves. */
function hasLeftTheLibrary(songPlan: SongPlan): boolean {
  return songPlan.status === 'removed-from-library' || songPlan.actions.some((action) => action.kind === 'remove');
}
