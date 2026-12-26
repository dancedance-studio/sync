import type { PartyFolderPlan, PlayerChoices, SongPlan, SyncPlan } from './sync-plan-types';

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
  // A press during the sync comes with a newer key than the outdated one, so it stays.
  const isPressOutdated = ({ librarySongId, outdatedStepsKey }: SongPlan): boolean => outdatedStepsKey !== undefined && (choices.stepsKeysBySongId?.get(librarySongId) ?? outdatedStepsKey) === outdatedStepsKey;
  const replaceEditedSongIds = getOpenIds(choices.replaceEditedSongIds, (songPlan) => isWaitingToReplaceEdits(songPlan) && !isPressOutdated(songPlan));
  const removeFromGameSongIds = getOpenIds(choices.removeFromGameSongIds, (songPlan) => hasLeftTheLibrary(songPlan) && !isPressOutdated(songPlan));
  const openStepsKeys = [...(choices.stepsKeysBySongId ?? [])].filter(([librarySongId]) => replaceEditedSongIds.has(librarySongId) || removeFromGameSongIds.has(librarySongId));
  return {
    replaceEditedSongIds,
    removeFromGameSongIds,
    ...(choices.stepsKeysBySongId ? { stepsKeysBySongId: new Map(openStepsKeys) } : {}),
    // "Keep" lasts while the song is out of the library. Should it come back and leave again, Sync asks again.
    keepInGameSongIds: getOpenIds(choices.keepInGameSongIds ?? new Set(), hasLeftTheLibrary),
    updateSongIds: getOpenIds(choices.updateSongIds, (songPlan) => songPlan.status !== 'synced'),
    ...(choices.partyStepsKeysByListId ? { partyStepsKeysByListId: getOpenPartyStepsKeys({ partyStepsKeysByListId: choices.partyStepsKeysByListId, partyFolderPlans: finalPlan.partyFolderPlans }) } : {}),
  };
}

/** Without plans the site didn't say which lists there are, so nothing is known to be done; the saved steps keep a press safe. */
function getOpenPartyStepsKeys({ partyStepsKeysByListId, partyFolderPlans }: { partyStepsKeysByListId: ReadonlyMap<string, ReadonlyMap<string, string>>; partyFolderPlans: readonly PartyFolderPlan[] | undefined }): ReadonlyMap<string, ReadonlyMap<string, string>> {
  if (!partyFolderPlans) return partyStepsKeysByListId;
  const openStepsKeysByListId = partyFolderPlans.filter((plan) => plan.isSynced).map(({ partyListId, songPlans }) => {
    const waitingPlansById = new Map(songPlans.filter(isWaitingToReplaceEdits).map((songPlan) => [songPlan.librarySongId, songPlan]));
    const openStepsKeys = [...(partyStepsKeysByListId.get(partyListId) ?? [])].filter(([librarySongId, stepsKey]) => waitingPlansById.has(librarySongId) && waitingPlansById.get(librarySongId)?.outdatedStepsKey !== stepsKey);
    return [partyListId, new Map(openStepsKeys)] as const;
  });
  return new Map(openStepsKeysByListId.filter(([, stepsKeysBySongId]) => stepsKeysBySongId.size > 0));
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
