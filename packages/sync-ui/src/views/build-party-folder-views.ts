/** Builds what the screens show about party lists' folders; shared by the website and the desktop app. */
import { getPartyFolders, type InstalledSongsRecord, type PartyFolder, type PartyFolderPlan, type SongFailure, type SongPlan, type SongSyncStatus, type SyncPartyList } from '@dancedance/sync-core';
import { getFailedSongsGroupTitle } from '../faults/sync-fault-words';
import type { LayoutPreview, PartyFolderView } from '../sync-ui-types';

const IN_GAME_STATUSES: ReadonlySet<SongSyncStatus> = new Set(['synced', 'update-available', 'you-edited-this']);
const NEEDS_AUDIO_STATUSES: ReadonlySet<SongSyncStatus> = new Set(['needs-audio', 'different-edit']);
const PREVIEW_FOLDER_COUNT = 2;
const PREVIEW_SONG_COUNT = 2;
const HOUR_MILLISECONDS = 60 * 60 * 1000;
const DAY_MILLISECONDS = 24 * HOUR_MILLISECONDS;

export interface PartyFolderViewInput {
  /** From the sync's final plan; missing when the site didn't say which lists the player syncs. */
  partyFolderPlans: readonly PartyFolderPlan[] | undefined;
  partyLists: readonly SyncPartyList[] | null;
  record: InstalledSongsRecord;
  now: Date;
  /** What the last sync couldn't bring (SyncOutcome.songFailures). */
  songFailures?: readonly SongFailure[];
  /** While a sync runs its songs aren't counted as failed. Missing: none runs. */
  isSyncing?: boolean;
}

/** Every party folder in the game, and every synced list, even before its first song is in. */
export function buildPartyFolderViews(input: PartyFolderViewInput): PartyFolderView[] {
  if (!input.partyFolderPlans) return getPartyFolders(input.record).map((partyFolder) => buildRecordedFolderView(partyFolder));
  const partyListsById = new Map((input.partyLists ?? []).map((partyList) => [partyList.partyListId, partyList]));
  return input.partyFolderPlans
    .filter((folderPlan) => folderPlan.isSynced || folderPlan.songPlans.length > 0)
    .map((folderPlan) => buildPlannedFolderView({ folderPlan, partyList: partyListsById.get(folderPlan.partyListId), input }));
}

function buildPlannedFolderView({ folderPlan, partyList, input }: { folderPlan: PartyFolderPlan; partyList: SyncPartyList | undefined; input: PartyFolderViewInput }): PartyFolderView {
  const failedSongIds = new Set((input.songFailures ?? []).filter((failure) => failure.partyListId === folderPlan.partyListId).map((failure) => failure.librarySongId));
  const inGameCount = folderPlan.songPlans.filter(isCopyInGame).length;
  const needsAudioCount = folderPlan.songPlans.filter((songPlan) => NEEDS_AUDIO_STATUSES.has(songPlan.status) && !failedSongIds.has(songPlan.librarySongId)).length;
  const songsWithOwnSteps = getSongsWithOwnSteps({ folderPlan, partyList });
  const needsYouTexts = [
    ...(failedSongIds.size === 0 || input.isSyncing === true ? [] : [getFailedSongsGroupTitle(failedSongIds.size)]),
    ...(needsAudioCount === 0 ? [] : [`${String(needsAudioCount)} ${needsAudioCount === 1 ? 'needs' : 'need'} audio`]),
  ];
  return {
    partyListId: folderPlan.partyListId,
    listName: folderPlan.listName,
    folderText: `Songs/${folderPlan.groupName}`,
    songCountText: folderPlan.isSynced && folderPlan.songPlans.length === 0 ? 'No ready songs yet' : describeSongsInGame(inGameCount),
    needsYouText: needsYouTexts.length === 0 ? null : needsYouTexts.join(' · '),
    endsText: folderPlan.isSynced ? getPartyListEndText({ endsAt: partyList?.endsAt ?? null, now: input.now }) : null,
    isLeaving: !folderPlan.isSynced,
    ...(folderPlan.isSynced && songsWithOwnSteps.length > 0 ? { songsWithOwnSteps } : {}),
  };
}

/** A copy whose update waits or failed is in the game all the same; only a new one isn't. */
function isCopyInGame({ status, actions }: SongPlan): boolean {
  return IN_GAME_STATUSES.has(status) || (status === 'syncing' && !actions.some((action) => action.kind === 'add'));
}

/** Without the songs superstep hides: it has no steps to give for them, so there is nothing to choose. */
function getSongsWithOwnSteps({ folderPlan, partyList }: { folderPlan: PartyFolderPlan; partyList: SyncPartyList | undefined }): { librarySongId: string; title: string }[] {
  const editedSongIds = new Set(folderPlan.songPlans.filter((songPlan) => songPlan.status === 'you-edited-this').map((songPlan) => songPlan.librarySongId));
  const titlesById = new Map((partyList?.songs ?? []).filter((song) => !song.hidden).map((song) => [song.librarySongId, song.title]));
  return [...editedSongIds].flatMap((librarySongId) => {
    const title = titlesById.get(librarySongId);
    return title === undefined ? [] : [{ librarySongId, title }];
  });
}

/** The site didn't say this time, so the folder is shown as the last sync left it. */
function buildRecordedFolderView(partyFolder: PartyFolder): PartyFolderView {
  return {
    partyListId: partyFolder.partyListId,
    listName: partyFolder.listName,
    folderText: `Songs/${partyFolder.groupName}`,
    songCountText: describeSongsInGame(partyFolder.installedSongs.length),
    needsYouText: null,
    endsText: null,
    isLeaving: false,
  };
}

function describeSongsInGame(songCount: number): string {
  return `${String(songCount)} ${songCount === 1 ? 'song' : 'songs'} in your game`;
}

/** "Ends in 2d", "Ends in 5h", "Ends within the hour"; null without an end, or once it has passed. */
export function getPartyListEndText({ endsAt, now }: { endsAt: string | null; now: Date }): string | null {
  if (endsAt === null) return null;
  const leftMilliseconds = new Date(endsAt).getTime() - now.getTime();
  if (!(leftMilliseconds > 0)) return null;
  if (leftMilliseconds < HOUR_MILLISECONDS) return 'Ends within the hour';
  if (leftMilliseconds < DAY_MILLISECONDS) return `Ends in ${String(Math.floor(leftMilliseconds / HOUR_MILLISECONDS))}h`;
  return `Ends in ${String(Math.floor(leftMilliseconds / DAY_MILLISECONDS))}d`;
}

/** The player's own party folders for the Folder layout screen's small tree; null when they sync none yet. */
export function buildPartyFolderPreview({ partyFolderPlans, partyLists, now }: Omit<PartyFolderViewInput, 'record'>): LayoutPreview | null {
  const partyListsById = new Map((partyLists ?? []).map((partyList) => [partyList.partyListId, partyList]));
  const syncedFolderPlans = (partyFolderPlans ?? []).filter((folderPlan) => folderPlan.isSynced);
  if (syncedFolderPlans.length === 0) return null;
  const groups = syncedFolderPlans.slice(0, PREVIEW_FOLDER_COUNT).map((folderPlan) => {
    const partyList = partyListsById.get(folderPlan.partyListId);
    const plannedSongIds = new Set(folderPlan.songPlans.map((songPlan) => songPlan.librarySongId));
    const songTitles = (partyList?.songs ?? []).filter((song) => !song.hidden || plannedSongIds.has(song.librarySongId)).map((song) => song.title);
    const endText = getPartyListEndText({ endsAt: partyList?.endsAt ?? null, now });
    return {
      groupName: folderPlan.groupName,
      isPartyFolder: true,
      ...(endText === null ? {} : { tagText: endText.toLowerCase() }),
      songTitles: songTitles.slice(0, PREVIEW_SONG_COUNT),
      moreSongCount: Math.max(0, songTitles.length - PREVIEW_SONG_COUNT),
      songTagText: 'copy',
    };
  });
  const moreFolderCount = syncedFolderPlans.length - groups.length;
  return { groups, ...(moreFolderCount > 0 ? { moreGroupsText: `+ ${String(moreFolderCount)} more party ${moreFolderCount === 1 ? 'list' : 'lists'}` } : {}) };
}
