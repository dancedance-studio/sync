import { getSongFolderPaths, getTargetFolderPaths, type FolderLayout } from '../layout/folder-layout';
import { getPartyFolderBaseName, getPartyFolderNames } from '../layout/party-folder-names';
import type { InstalledSongCheck } from '../ownership/installed-song-check';
import type { InstalledSongsRecord } from '../ownership/installed-songs';
import { getStepsKey } from '../ownership/steps-key';
import { getPartyFolders, type PartyFolder, type PartyFolderCheck } from '../ownership/party-folders';
import { getNameKey, isSamePath, type SongsPath } from '../songs-folder/songs-path';
import type { AudioMatch, PartyFolderPlan, PartyListToSync, PlayerChoices, SongPlan, SyncAction, SyncPlan, LibrarySong } from './sync-plan-types';

export interface SyncPlanInput {
  librarySongs: readonly LibrarySong[];
  record: InstalledSongsRecord;
  /** checkInstalledSongs() for every song in the record. */
  checks: readonly InstalledSongCheck[];
  audioMatchesBySongId: ReadonlyMap<string, AudioMatch>;
  layout: FolderLayout;
  playerGroupNames: readonly string[];
  foreignFolderNamesByGroupKey?: ReadonlyMap<string, readonly string[]>;
  choices: PlayerChoices;
  shouldUpdateAutomatically: boolean;
  /**
   * The party lists the player syncs. Missing or null when the site didn't say (an older site without party lists, or
   * it couldn't be reached): the party folders then stay exactly as they are, since an unknown list hasn't ended.
   */
  partyLists?: readonly PartyListToSync[] | null;
  /** checkPartyFolders() for every party folder in the record. */
  partyFolderChecks?: readonly PartyFolderCheck[];
}

/**
 * What to do for every song, and the status each row shows. Pure: it reads nothing and writes nothing, so the same
 * input always gives the same plan, and a plan that has been carried out plans nothing more.
 */
export function buildSyncPlan(input: SyncPlanInput): SyncPlan {
  const partyFolders = getPartyFolders(input.record);
  const partyFolderNamesById = getPartyFolderNames({ partyLists: input.partyLists ?? [], partyFolders, playerGroupNames: input.playerGroupNames, ownedGroupNames: input.record.ownedGroupNames });
  // The layout never puts a song into a party folder: to it, those names are taken like the player's own.
  const partyGroupNames = [...partyFolderNamesById.values(), ...partyFolders.map((partyFolder) => partyFolder.groupName)];
  const layoutPlan = buildLayoutPlan({ ...input, playerGroupNames: [...input.playerGroupNames, ...partyGroupNames] });
  if (!input.partyLists) return layoutPlan;
  return { ...layoutPlan, partyFolderPlans: buildPartyFolderPlans({ input, partyLists: input.partyLists, partyFolderNamesById }) };
}

function buildLayoutPlan(input: SyncPlanInput): SyncPlan {
  const checksBySongId = new Map(input.checks.map((check) => [check.installedSong.librarySongId, check]));
  const targetPathsBySongId = getTargetFolderPaths({
    songs: input.librarySongs,
    layout: input.layout,
    playerGroupNames: input.playerGroupNames,
    record: { ...input.record, installedSongs: input.checks.filter(isStillOurs).map((check) => check.installedSong) },
    foreignFolderNamesByGroupKey: withLostFoldersAsForeign({ foreignFolderNamesByGroupKey: input.foreignFolderNamesByGroupKey, checks: input.checks }),
  });
  const librarySongPlans = input.librarySongs.map((song) => planLibrarySong({ song, check: checksBySongId.get(song.librarySongId), target: targetPathsBySongId.get(song.librarySongId), input }));
  const librarySongIds = new Set(input.librarySongs.map((song) => song.librarySongId));
  const leftChecks = input.checks.filter((check) => !librarySongIds.has(check.installedSong.librarySongId));
  return {
    songPlans: [...librarySongPlans, ...leftChecks.filter(isStillOurs).map((check) => planSongLeftTheLibrary({ check, choices: input.choices }))],
    forgetActions: leftChecks.filter((check) => !isStillOurs(check)).map((check) => buildForgetAction(check)),
  };
}

function planLibrarySong({ song, check, target, input }: { song: LibrarySong; check: InstalledSongCheck | undefined; target: SongsPath | undefined; input: SyncPlanInput }): SongPlan {
  if (!target) throw new Error(`No folder was chosen for the library song ${song.librarySongId}. This is a bug in Sync; please report it.`);
  if (!check || !isStillOurs(check)) {
    const forgetActions = check ? [buildForgetAction(check)] : [];
    return planNewSong({ song, target, match: input.audioMatchesBySongId.get(song.librarySongId), forgetActions });
  }
  // Only a copy that is edited now: once the edits are replaced the song is synced, and later edits are asked about again.
  const isReplacingWanted = check.state === 'edited' && input.choices.replaceEditedSongIds.has(song.librarySongId);
  const outdatedPress = isReplacingWanted ? getOutdatedPress({ check, choices: input.choices }) : {};
  const isReplacingEdits = isReplacingWanted && outdatedPress.outdatedStepsKey === undefined;
  if (check.state === 'edited' && !isReplacingEdits) return { ...planEditedSong({ song, check, target }), ...outdatedPress };
  return planInstalledSong({ song, check, target, isUpdateWanted: isReplacingEdits || input.shouldUpdateAutomatically || input.choices.updateSongIds.has(song.librarySongId), isReplacingEdits });
}

function planNewSong({ song, target, match, forgetActions }: { song: LibrarySong; target: SongsPath; match: AudioMatch | undefined; forgetActions: SyncAction[] }): SongPlan {
  const librarySongId = song.librarySongId;
  if (match?.kind === 'matched') {
    const addAction: SyncAction = { kind: 'add', librarySongId, to: target, chartVersion: song.chartVersion, audio: { sourceId: match.sourceId, shiftSeconds: match.shiftSeconds, videoSourceId: match.videoSourceId ?? null } };
    return { librarySongId, status: 'syncing', actions: [...forgetActions, addAction], isWaitingForAddon: false };
  }
  if (match?.kind === 'different-edit') return { librarySongId, status: 'different-edit', actions: forgetActions, isWaitingForAddon: false };
  return { librarySongId, status: 'needs-audio', actions: forgetActions, isWaitingForAddon: match?.isWaitingForAddon ?? false };
}

/** The player's edits stay: the song can still move with a layout change (its files move untouched), never update. */
function planEditedSong({ song, check, target }: { song: LibrarySong; check: InstalledSongCheck; target: SongsPath }): SongPlan {
  const actions = getMoveActions({ check, to: target });
  return { librarySongId: song.librarySongId, status: actions.length > 0 ? 'syncing' : 'you-edited-this', actions, isWaitingForAddon: false };
}

function planInstalledSong(options: { song: LibrarySong; check: InstalledSongCheck; target: SongsPath; isUpdateWanted: boolean; isReplacingEdits: boolean }): SongPlan {
  const { song, check, target } = options;
  const librarySongId = song.librarySongId;
  const hasNewSteps = check.installedSong.chartVersion !== song.chartVersion;
  const shouldUpdate = options.isReplacingEdits || (hasNewSteps && options.isUpdateWanted);
  const updateActions: SyncAction[] = shouldUpdate ? [{ kind: 'update', librarySongId, at: target, chartVersion: song.chartVersion, ...getSeenSteps(check) }] : [];
  const actions = [...getMoveActions({ check, to: target }), ...updateActions];
  if (actions.length > 0) return { librarySongId, status: 'syncing', actions, isWaitingForAddon: false };
  return { librarySongId, status: hasNewSteps ? 'update-available' : 'synced', actions, isWaitingForAddon: false };
}

/** Removing a song from the library never removes it from the game unless the player says so. */
function planSongLeftTheLibrary({ check, choices }: { check: InstalledSongCheck; choices: PlayerChoices }): SongPlan {
  const { librarySongId, folderPath } = check.installedSong;
  const isKeptInGame = choices.keepInGameSongIds?.has(librarySongId) === true;
  const isRemovalWanted = choices.removeFromGameSongIds.has(librarySongId);
  const outdatedPress = isRemovalWanted ? getOutdatedPress({ check, choices }) : {};
  if (!isRemovalWanted || outdatedPress.outdatedStepsKey !== undefined) return { librarySongId, status: 'removed-from-library', actions: [], isWaitingForAddon: false, ...(isKeptInGame ? { isKeptInGame } : {}), ...outdatedPress };
  return { librarySongId, status: 'syncing', actions: [{ kind: 'remove', librarySongId, at: folderPath, ...getSeenSteps(check) }], isWaitingForAddon: false };
}

/** A press is about the steps the player had then. Other steps by now are a newer edit, so the row asks again. */
function getOutdatedPress({ check, choices }: { check: InstalledSongCheck; choices: PlayerChoices }): Pick<SongPlan, 'outdatedStepsKey'> {
  const pressedStepsKey = choices.stepsKeysBySongId?.get(check.installedSong.librarySongId);
  return pressedStepsKey === undefined || pressedStepsKey === check.stepsKey ? {} : { outdatedStepsKey: pressedStepsKey };
}

function getSeenSteps({ installedSong, stepsKey }: InstalledSongCheck): { seenStepsKey?: string } {
  return stepsKey === undefined || stepsKey === getStepsKey(installedSong.chartHashesByFileName) ? {} : { seenStepsKey: stepsKey };
}

function buildPartyFolderPlans({ input, partyLists, partyFolderNamesById }: { input: SyncPlanInput; partyLists: readonly PartyListToSync[]; partyFolderNamesById: ReadonlyMap<string, string> }): PartyFolderPlan[] {
  const checksByPartyListId = new Map((input.partyFolderChecks ?? []).map((folderCheck) => [folderCheck.partyListId, folderCheck.checks]));
  const syncedPartyListIds = new Set(partyLists.map((partyList) => partyList.partyListId));
  const syncedFolderPlans = partyLists.map((partyList) => planSyncedPartyFolder({
    partyList,
    groupName: partyFolderNamesById.get(partyList.partyListId) ?? getPartyFolderBaseName(partyList.gameFolderName),
    checks: checksByPartyListId.get(partyList.partyListId) ?? [],
    input,
  }));
  const goneFolders = getPartyFolders(input.record).filter((partyFolder) => !syncedPartyListIds.has(partyFolder.partyListId));
  const goneFolderPlans = goneFolders.map((partyFolder) => planGonePartyFolder({ partyFolder, checks: checksByPartyListId.get(partyFolder.partyListId) ?? [] }));
  return [...syncedFolderPlans, ...goneFolderPlans];
}

/** Copies of the list's ready songs, planned like layout songs but all in the list's own folder. */
function planSyncedPartyFolder(options: { partyList: PartyListToSync; groupName: string; checks: readonly InstalledSongCheck[]; input: SyncPlanInput }): PartyFolderPlan {
  const { partyList, groupName, checks } = options;
  const input: SyncPlanInput = { ...options.input, choices: getPartyListChoices({ partyList, choices: options.input.choices }) };
  const checksBySongId = new Map(checks.map((check) => [check.installedSong.librarySongId, check]));
  const songs = getSongsOnce(partyList.songs).flatMap((song) => getSongToPlan({ song, check: checksBySongId.get(song.librarySongId) }) ?? []);
  const targetPathsBySongId = getSongFolderPaths({
    songs,
    groupNamesBySongId: new Map(songs.map((song) => [song.librarySongId, groupName])),
    record: { version: 1, installedSongs: checks.filter(isStillOurs).map((check) => check.installedSong), ownedGroupNames: [] },
    foreignFolderNamesByGroupKey: withLostFoldersAsForeign({ foreignFolderNamesByGroupKey: input.foreignFolderNamesByGroupKey, checks }),
  });
  const songIds = new Set(songs.map((song) => song.librarySongId));
  const leftChecks = checks.filter((check) => !songIds.has(check.installedSong.librarySongId));
  return {
    partyListId: partyList.partyListId,
    listName: partyList.name,
    baseName: getPartyFolderBaseName(partyList.gameFolderName),
    groupName,
    isSynced: true,
    songPlans: [
      ...songs.map((song) => planLibrarySong({ song, check: checksBySongId.get(song.librarySongId), target: targetPathsBySongId.get(song.librarySongId), input })),
      ...leftChecks.filter(isStillOurs).map((check) => planCopyLeftTheList(check)),
    ],
    forgetActions: leftChecks.filter((check) => !isStillOurs(check)).map((check) => buildForgetAction(check)),
  };
}

/**
 * Edits in this list's copies go only by a press on this list. The one on the song's normal row is about the layout's
 * copy, and a hidden song has no steps on superstep to bring instead.
 */
function getPartyListChoices({ partyList, choices }: { partyList: PartyListToSync; choices: PlayerChoices }): PlayerChoices {
  const stepsKeysBySongId = choices.partyStepsKeysByListId?.get(partyList.partyListId) ?? new Map<string, string>();
  const hiddenSongIds = new Set(partyList.songs.filter((song) => song.hidden).map((song) => song.librarySongId));
  return { ...choices, stepsKeysBySongId, replaceEditedSongIds: new Set([...stepsKeysBySongId.keys()].filter((librarySongId) => !hiddenSongIds.has(librarySongId))) };
}

/**
 * superstep has no files for a hidden song: a copy that is in the game stays as it is, so its steps count as the newest
 * there are, and without a copy there is nothing to do or to ask the player.
 */
function getSongToPlan({ song, check }: { song: LibrarySong; check: InstalledSongCheck | undefined }): LibrarySong | null {
  if (!song.hidden) return song;
  return check && isStillOurs(check) ? { ...song, chartVersion: check.installedSong.chartVersion } : null;
}

/** The list ended, was deleted or isn't synced any more: known from the record alone, so it works after the site forgot it. */
function planGonePartyFolder({ partyFolder, checks }: { partyFolder: PartyFolder; checks: readonly InstalledSongCheck[] }): PartyFolderPlan {
  return {
    partyListId: partyFolder.partyListId,
    listName: partyFolder.listName,
    baseName: partyFolder.baseName,
    groupName: partyFolder.groupName,
    isSynced: false,
    songPlans: checks.filter(isStillOurs).map((check) => planCopyLeftTheList(check)),
    forgetActions: checks.filter((check) => !isStillOurs(check)).map((check) => buildForgetAction(check)),
  };
}

/** A copy goes with its list. One the player edited or added steps to stays in the game as theirs: Sync never deletes those unasked. */
function planCopyLeftTheList(check: InstalledSongCheck): SongPlan {
  const { librarySongId, folderPath } = check.installedSong;
  if (check.state === 'edited' || (check.addedFileNames ?? []).length > 0) return { librarySongId, status: 'you-edited-this', actions: [buildForgetAction(check)], isWaitingForAddon: false };
  return { librarySongId, status: 'syncing', actions: [{ kind: 'remove', librarySongId, at: folderPath }], isWaitingForAddon: false };
}

/** A list holds each song once; should the site ever send one twice, the first one counts. */
function getSongsOnce(songs: readonly LibrarySong[]): LibrarySong[] {
  const seenSongIds = new Set<string>();
  return songs.filter((song) => {
    if (seenSongIds.has(song.librarySongId)) return false;
    seenSongIds.add(song.librarySongId);
    return true;
  });
}

function getMoveActions({ check, to }: { check: InstalledSongCheck; to: SongsPath }): SyncAction[] {
  const { librarySongId, folderPath } = check.installedSong;
  return isSamePath({ first: folderPath, second: to }) ? [] : [{ kind: 'move', librarySongId, from: folderPath, to, ...getSeenSteps(check) }];
}

function buildForgetAction(check: InstalledSongCheck): SyncAction {
  return { kind: 'forget', librarySongId: check.installedSong.librarySongId };
}

function isStillOurs(check: InstalledSongCheck): boolean {
  return check.state === 'intact' || check.state === 'edited';
}

/** A folder the player replaced keeps its name for them: a new install of that song must pick another. */
function withLostFoldersAsForeign({ foreignFolderNamesByGroupKey, checks }: { foreignFolderNamesByGroupKey: ReadonlyMap<string, readonly string[]> | undefined; checks: readonly InstalledSongCheck[] }): Map<string, string[]> {
  const namesByGroupKey = new Map([...(foreignFolderNamesByGroupKey ?? [])].map(([groupKey, names]) => [groupKey, [...names]]));
  for (const check of checks.filter((candidate) => candidate.state === 'not-ours')) {
    const [groupName, folderName] = check.installedSong.folderPath;
    if (groupName === undefined || folderName === undefined) continue;
    const groupKey = getNameKey(groupName);
    namesByGroupKey.set(groupKey, [...(namesByGroupKey.get(groupKey) ?? []), folderName]);
  }
  return namesByGroupKey;
}
