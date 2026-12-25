/** Builds what the screens show from a sync's results; shared by the website and the desktop app. */
import {
  CLASH_PREFIX,
  FOLDER_LAYOUTS,
  findInstalledSong,
  getOtherVersionsInGame,
  getSongFolderMoves,
  getSongVersionWords,
  getTargetFolderPaths,
  getVersionsInGame,
  isGeneratedSongActivityEvent,
  isSettledSongPlan,
  type ActivityEvent,
  type ActivityLogEvent,
  type GeneratedSongActivityEvent,
  type GeneratedSongActivityStep,
  type AudioSearchResult,
  type FolderLayout,
  type InstalledSong,
  type InstalledSongsRecord,
  type SongPlan,
  type SongSyncStatus,
  type LibrarySongDetails,
  type SyncPartyList,
  type VersionsInGame,
} from '@dancedance/sync-core';
import type { ActivityEntryView, ActivityKind, DifficultyLevels, LayoutPreview, LayoutPreviewGroup, LayoutPreviewsByLayout, SongAudioSource, SongDetailsView, SongRemovalView, SongRowView, TrayStatus } from '../sync-ui-types';
import { getGroupColorHex } from './group-colors';

const PREVIEW_GROUP_COUNT = 3;
const MORE_GROUP_NOUNS_BY_LAYOUT: Readonly<Record<FolderLayout, { one: string; many: string }>> = {
  'one-group': { one: 'group', many: 'groups' },
  'by-genre': { one: 'genre', many: 'genres' },
  'by-artist': { one: 'artist', many: 'artists' },
  'my-groups': { one: 'group', many: 'groups' },
};
const PREVIEW_SONG_COUNT = 3;
const ACTIVITY_KINDS_BY_EVENT_KIND: Readonly<Record<ActivityEvent['kind'], ActivityKind>> = { added: 'added', updated: 'updated', moved: 'moved', removed: 'removed', failed: 'write-failed' };
const ACTIVITY_VERBS_BY_EVENT_KIND: Readonly<Record<ActivityEvent['kind'], string>> = { added: 'Added ', updated: 'Updated ', moved: 'Moved ', removed: 'Removed ', failed: 'Couldn’t save ' };
const GENERATED_SONG_TEXTS_BY_STEP: Readonly<Record<GeneratedSongActivityStep, { kind: ActivityKind; textBefore: string; getTextAfter: (event: GeneratedSongActivityEvent) => string }>> = {
  'started': { kind: 'generating', textBefore: 'Started making ', getTextAfter: (event) => ` with ${event.generatorName}` },
  'resumed': { kind: 'generating', textBefore: 'Went on making ', getTextAfter: (event) => ` with ${event.generatorName}` },
  'not-cancelled': { kind: 'generating', textBefore: 'Couldn’t cancel ', getTextAfter: () => '' },
  'written': { kind: 'generated', textBefore: 'Made ', getTextAfter: (event) => ` with ${event.generatorName}` },
  'added-to-library': { kind: 'generated', textBefore: 'Made ', getTextAfter: () => ' for the library' },
  'kept-library-song': { kind: 'generated', textBefore: 'Kept the library song of ', getTextAfter: () => '' },
  'failed': { kind: 'generate-failed', textBefore: 'Couldn’t make ', getTextAfter: (event) => ` with ${event.generatorName}` },
  'cancelled': { kind: 'generate-cancelled', textBefore: 'Cancelled ', getTextAfter: () => '' },
};
const DAY_FORMAT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const DAY_WITH_YEAR_FORMAT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const TIME_FORMAT = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

export interface SongViewInput {
  librarySongs: readonly LibrarySongDetails[];
  songPlans: readonly SongPlan[];
  audioResultsBySongId: ReadonlyMap<string, AudioSearchResult>;
  record: InstalledSongsRecord;
  pickedSongIds: ReadonlySet<string>;
  /** Which addon each downloaded file came from. */
  addonNamesBySourceId: ReadonlyMap<string, string>;
  /** The party lists the player syncs: they say why superstep hides a song that also left the library. */
  partyLists?: readonly SyncPartyList[] | null;
  /** Rows and the question before removing say whose steps a song has. Leave it out for both as they were before versions. */
  shouldNameMakers?: boolean;
}

export function buildSongRows(input: SongViewInput): SongRowView[] {
  const plansBySongId = new Map(input.songPlans.map((songPlan) => [songPlan.librarySongId, songPlan]));
  const versionsInGame = input.shouldNameMakers === true ? getVersionsInGame(input.record) : null;
  return [
    ...input.librarySongs.map((song) => buildSongRow({ input, versionsInGame, song, status: plansBySongId.get(song.librarySongId)?.status ?? 'needs-audio' })),
    ...getSongsLeftInGame(input).map((song) => ({
      // Also while a removal that failed waits for the next sync, so the player can still change their mind.
      ...buildSongRow({ input, versionsInGame, song, status: 'removed-from-library' }),
      note: getHiddenSongMessage({ partyLists: input.partyLists, librarySongId: song.librarySongId }),
      ...(plansBySongId.get(song.librarySongId)?.isKeptInGame === true ? { statusActions: [] } : {}),
    })),
  ];
}

function buildSongRow({ input, versionsInGame, song, status }: { input: SongViewInput; versionsInGame: VersionsInGame | null; song: LibrarySongDetails; status: SongSyncStatus }): SongRowView {
  return {
    librarySongId: song.librarySongId,
    title: song.title,
    artist: song.artist,
    genre: song.genre,
    coverArtUrl: null,
    levels: getDifficultyLevels(song.levels),
    status,
    audioSource: getAudioSource({ input, librarySongId: song.librarySongId }),
    addedAt: 0,
    note: getSongNote({ input, librarySongId: song.librarySongId }),
    ...(versionsInGame ? buildVersionViews({ input, versionsInGame, song }) : {}),
  };
}

/** Only a song that is in the game can be removed from it. */
function buildVersionViews({ input, versionsInGame, song }: { input: SongViewInput; versionsInGame: VersionsInGame; song: LibrarySongDetails }): Pick<SongRowView, 'version' | 'removal'> {
  const version = getSongVersionWords({ librarySongId: song.librarySongId, song, versionsInGame });
  const installedSong = findInstalledSong({ record: input.record, librarySongId: song.librarySongId });
  return installedSong ? { version, removal: buildSongRemoval({ song, installedSong, versionsInGame }) } : { version };
}

/** superstep's own steps with no other version in the game need no row: there is nothing to mix the song up with. */
function buildSongRemoval({ song, installedSong, versionsInGame }: { song: LibrarySongDetails; installedSong: InstalledSong; versionsInGame: VersionsInGame }): SongRemovalView {
  const otherVersions = getOtherVersionsInGame({ librarySongId: song.librarySongId, song, versionsInGame });
  const [otherVersion] = otherVersions;
  const isBySuperstep = song.playerVersion === undefined && song.songPageId !== undefined;
  return {
    gameFolderPath: getGameFolderPath(installedSong),
    otherVersionCount: otherVersions.length,
    otherMakerName: otherVersion && otherVersions.length === 1 ? getSongVersionWords({ librarySongId: otherVersion.librarySongId, song: otherVersion.known, versionsInGame }).makerName : null,
    isMakerKnown: song.playerVersion !== undefined || isBySuperstep,
    shouldShowRow: otherVersions.length > 0 || !isBySuperstep,
    withdrawal: installedSong.known?.withdrawal ?? null,
  };
}

function getGameFolderPath({ folderPath }: InstalledSong): string {
  return ['Songs', ...folderPath].join('/');
}

/** Songs that left the library while their copy is still in the game: the sync has a plan for them, the site sends nothing. */
function getSongsLeftInGame({ librarySongs, songPlans, record }: SongViewInput): LibrarySongDetails[] {
  const librarySongIds = new Set(librarySongs.map((song) => song.librarySongId));
  const leftSongIds = songPlans.map((songPlan) => songPlan.librarySongId).filter((librarySongId) => !librarySongIds.has(librarySongId));
  return leftSongIds.flatMap((librarySongId) => {
    const installedSong = findInstalledSong({ record, librarySongId });
    return installedSong ? [buildSongFromInstalledCopy(installedSong)] : [];
  });
}

/** An older record holds no title or artist: the song then goes by its folder's name and the rest is left empty. */
function buildSongFromInstalledCopy({ librarySongId, folderPath, chartVersion, known }: InstalledSong): LibrarySongDetails {
  const versionFields = { ...(known?.songPageId === undefined ? {} : { songPageId: known.songPageId }), ...(known?.playerVersion ? { playerVersion: { ...known.playerVersion, ladderStatus: null } } : {}) };
  return { ...versionFields, librarySongId, slug: '', title: known?.title ?? folderPath.at(-1) ?? 'A song', artist: known?.artist ?? '', album: null, genre: null, lengthSeconds: 0, levels: [...(known?.levels ?? [])], bpm: null, videoId: null, chartVersion, imageKinds: [], hasFingerprint: false };
}

export function buildSongDetailsById(input: SongViewInput): Record<string, SongDetailsView> {
  const rowsById = new Map(buildSongRows(input).map((row) => [row.librarySongId, row]));
  return Object.fromEntries([...input.librarySongs, ...getSongsLeftInGame(input)].flatMap((song) => {
    const row = rowsById.get(song.librarySongId);
    return row ? [[song.librarySongId, buildSongDetails({ input, song, row })]] : [];
  }));
}

function buildSongDetails({ input, song, row }: { input: SongViewInput; song: LibrarySongDetails; row: SongRowView }): SongDetailsView {
  const installedSong = findInstalledSong({ record: input.record, librarySongId: song.librarySongId });
  const match = input.audioResultsBySongId.get(song.librarySongId)?.match;
  const shiftSeconds = installedSong?.music.shiftSeconds ?? (match?.kind === 'matched' ? match.shiftSeconds : null);
  return {
    song: row,
    album: song.album,
    bpmText: song.bpm === null ? '—' : `${String(Math.round(song.bpm))} BPM`,
    lengthText: song.lengthSeconds > 0 ? formatLength(song.lengthSeconds) : '—',
    statusNote: row.note ?? null,
    audioMatch: {
      fileName: installedSong?.music.fileName ?? null,
      edit: installedSong || match?.kind === 'matched' ? 'same' : match?.kind === 'different-edit' ? 'different' : 'unknown',
      timingText: shiftSeconds === null ? 'Not lined up yet.' : describeShift(shiftSeconds),
      confidence: installedSong || match?.kind === 'matched' ? 9 : 0,
    },
    gameFolderPath: installedSong ? getGameFolderPath(installedSong) : null,
    chartVersionText: installedSong ? `Version ${installedSong.chartVersion}` : `Version ${song.chartVersion}`,
    updateNote: row.status === 'update-available' ? 'The library has newer steps for this song.' : null,
  };
}

function getAudioSource({ input, librarySongId }: { input: SongViewInput; librarySongId: string }): SongAudioSource {
  if (input.pickedSongIds.has(librarySongId)) return { kind: 'picked-file' };
  const match = input.audioResultsBySongId.get(librarySongId)?.match;
  const sourceId = match && match.kind !== 'not-found' ? match.sourceId : null;
  const addonName = sourceId ? input.addonNamesBySourceId.get(sourceId) : undefined;
  if (addonName) return { kind: 'addon', addonName };
  if (findInstalledSong({ record: input.record, librarySongId }) || match?.kind === 'matched') return { kind: 'music-folder' };
  return { kind: 'none' };
}

function getSongNote({ input, librarySongId }: { input: SongViewInput; librarySongId: string }): string | null {
  const result = input.audioResultsBySongId.get(librarySongId);
  if (!result) return null;
  if (result.match.kind === 'not-found' && result.match.isWaitingForAddon) return result.addonMessages[0] ?? 'Waiting for an addon · we’ll try again';
  return result.match.kind === 'matched' ? null : (result.addonMessages[0] ?? null);
}

function getHiddenSongMessage({ partyLists, librarySongId }: { partyLists: readonly SyncPartyList[] | null | undefined; librarySongId: string }): string | null {
  const songs = (partyLists ?? []).flatMap((partyList) => partyList.songs);
  return songs.find((song) => song.librarySongId === librarySongId && song.hidden)?.hidden?.message || null;
}

/** Five levels in the game's order, null where a chart doesn't exist. */
function getDifficultyLevels(levels: readonly (number | null)[]): DifficultyLevels {
  return [levels[0] ?? null, levels[1] ?? null, levels[2] ?? null, levels[3] ?? null, levels[4] ?? null];
}

/** "Moved the steps 0.18 s later to fit your copy." */
export function describeShift(shiftSeconds: number): string {
  if (Math.abs(shiftSeconds) < 0.005) return 'Your copy starts exactly like ours; nothing to move.';
  return `Moved the steps ${Math.abs(shiftSeconds).toFixed(2)} s ${shiftSeconds > 0 ? 'later' : 'earlier'} to fit your copy.`;
}

function formatLength(seconds: number): string {
  const wholeSeconds = Math.round(seconds);
  return `${String(Math.floor(wholeSeconds / 60))}:${String(wholeSeconds % 60).padStart(2, '0')}`;
}

/**
 * Newest first: a sync's events and the steps of making songs with generators. With shouldNameMakers a line says the
 * words that were saved with it; lines from before Sync saved them stay as they are.
 */
export function buildActivityEntries({ events, librarySongs, shouldNameMakers = false }: { events: readonly ActivityLogEvent[]; librarySongs: readonly LibrarySongDetails[]; shouldNameMakers?: boolean }): ActivityEntryView[] {
  const titlesById = new Map(librarySongs.map((song) => [song.librarySongId, song.title]));
  return [...events].reverse().map((event, index) => {
    const entryId = `${event.at}-${String(index)}`;
    return isGeneratedSongActivityEvent(event) ? buildGeneratedSongEntry({ event, entryId }) : withSavedSong({ entry: buildSyncEntry({ event, entryId, titlesById }), event, isNamingMakers: shouldNameMakers });
  });
}

/** The second line already says the folder, so only a move, which is about folders, still names one in the first. */
function withSavedSong({ entry, event, isNamingMakers }: { entry: ActivityEntryView; event: ActivityEvent; isNamingMakers: boolean }): ActivityEntryView {
  if (!isNamingMakers || !event.song) return entry;
  const { title, makerName, labelText } = event.song;
  return { ...entry, highlightedText: title, version: { makerName, labelText }, textAfter: event.kind === 'moved' ? entry.textAfter : '' };
}

/** A line's sentence as plain text, for the support log: "Added Night Drive by @mika_steps · calm". */
export function getActivityEntryText({ textBefore, highlightedText, version, textAfter }: ActivityEntryView): string {
  const makerText = version?.makerName ? ` by ${version.makerName}` : '';
  const labelText = version?.labelText ? ` · ${version.labelText}` : '';
  return `${textBefore}${highlightedText}${makerText}${labelText}${textAfter}`;
}

function buildSyncEntry({ event, entryId, titlesById }: { event: ActivityEvent; entryId: string; titlesById: ReadonlyMap<string, string> }): ActivityEntryView {
  const groupName = event.folderPath[0] ?? 'your game';
  return {
    entryId,
    kind: ACTIVITY_KINDS_BY_EVENT_KIND[event.kind],
    ...formatEntryTime(event.at),
    textBefore: ACTIVITY_VERBS_BY_EVENT_KIND[event.kind],
    highlightedText: titlesById.get(event.librarySongId) ?? event.folderPath.at(-1) ?? 'a song',
    textAfter: getSyncEntryTextAfter({ event, groupName }),
    summaryText: event.message ?? (event.kind === 'removed' ? `Deleted only Songs/${event.folderPath.join('/')}` : `Songs/${event.folderPath.join('/')}`),
    details: [{ label: 'Folder', value: `Songs/${event.folderPath.join('/')}` }, ...(event.failure ? [{ label: 'Problem', value: event.failure }] : [])],
  };
}

function buildGeneratedSongEntry({ event, entryId }: { event: GeneratedSongActivityEvent; entryId: string }): ActivityEntryView {
  const texts = GENERATED_SONG_TEXTS_BY_STEP[event.step];
  const folderText = event.folderPath.length > 0 ? `Songs/${event.folderPath.join('/')}` : null;
  return {
    entryId,
    kind: texts.kind,
    ...formatEntryTime(event.at),
    textBefore: texts.textBefore,
    highlightedText: event.songTitle,
    textAfter: texts.getTextAfter(event),
    summaryText: event.message ?? (event.step === 'written' && event.folderPath[0] ? `In ${event.folderPath[0]}` : folderText) ?? `With ${event.generatorName}`,
    details: [{ label: 'Generator', value: event.generatorName }, ...(folderText ? [{ label: 'Folder', value: folderText }] : []), ...(event.message ? [{ label: 'Problem', value: event.message }] : [])],
  };
}

function getSyncEntryTextAfter({ event, groupName }: { event: ActivityEvent; groupName: string }): string {
  if (event.kind === 'failed' || event.kind === 'updated') return '';
  if (event.kind === 'removed') return event.partyListId === undefined ? ' from your game' : ` from ${groupName}`;
  return ` to ${groupName}`;
}

function formatEntryTime(isoTime: string): { dayText: string; timeText: string } {
  const at = new Date(isoTime);
  return { dayText: getDayText({ at, now: new Date() }), timeText: TIME_FORMAT.format(at) };
}

/** "Today", "Yesterday", "Oct 20", or "Oct 20, 2025" for another year. */
export function getDayText({ at, now }: { at: Date; now: Date }): string {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayLength = 24 * 60 * 60 * 1000;
  if (at.getTime() >= startOfToday) return 'Today';
  if (at.getTime() >= startOfToday - dayLength) return 'Yesterday';
  return at.getFullYear() === now.getFullYear() ? DAY_FORMAT.format(at) : DAY_WITH_YEAR_FORMAT.format(at);
}

export function buildLayoutViews({ librarySongs, record, playerGroupNames }: { librarySongs: readonly LibrarySongDetails[]; record: InstalledSongsRecord; playerGroupNames: readonly string[] }): { previewsByLayout: LayoutPreviewsByLayout; movingSongCountsByLayout: Record<FolderLayout, number> } {
  const entries = FOLDER_LAYOUTS.map((layout) => {
    const targetPathsBySongId = getTargetFolderPaths({ songs: librarySongs, layout, playerGroupNames, record });
    return { layout, preview: buildLayoutPreview({ layout, targetPathsBySongId, librarySongs }), movingCount: getSongFolderMoves({ record, targetPathsBySongId }).length };
  });
  return {
    previewsByLayout: Object.fromEntries(entries.map((entry) => [entry.layout, entry.preview])) as LayoutPreviewsByLayout,
    movingSongCountsByLayout: Object.fromEntries(entries.map((entry) => [entry.layout, entry.movingCount])) as Record<FolderLayout, number>,
  };
}

/** The one group shows its song count; genres and artists show a few groups and how many more there are. */
function buildLayoutPreview({ layout, targetPathsBySongId, librarySongs }: { layout: FolderLayout; targetPathsBySongId: ReadonlyMap<string, readonly string[]>; librarySongs: readonly LibrarySongDetails[] }): LayoutPreview {
  if (layout === 'my-groups') return buildMyGroupsPreview({ targetPathsBySongId, librarySongs });
  const titlesByGroup = getSongTitlesByGroup({ targetPathsBySongId, librarySongs });
  const groups = [...titlesByGroup].slice(0, PREVIEW_GROUP_COUNT).map(([groupName, titles]) => ({
    groupName,
    ...(layout === 'one-group' ? { tagText: `${String(titles.length)} ${titles.length === 1 ? 'song' : 'songs'}` } : {}),
    songTitles: titles.slice(0, PREVIEW_SONG_COUNT),
    moreSongCount: Math.max(0, titles.length - PREVIEW_SONG_COUNT),
  }));
  return { groups, moreGroupsText: getMoreGroupsText({ layout, moreGroupCount: titlesByGroup.size - groups.length }) };
}

/**
 * The player's biggest groups with their song counts, then Ungrouped, which shows while it has songs. Every one of these
 * folders starts with the same "superstep - ", so the small tree leaves it off and names the groups as the site does.
 */
function buildMyGroupsPreview({ targetPathsBySongId, librarySongs }: { targetPathsBySongId: ReadonlyMap<string, readonly string[]>; librarySongs: readonly LibrarySongDetails[] }): LayoutPreview {
  const groupedSongs = librarySongs.filter((song) => (song.groupFolderName ?? null) !== null);
  const ungroupedSongs = librarySongs.filter((song) => (song.groupFolderName ?? null) === null);
  const titlesByGroup = getSongTitlesByGroup({ targetPathsBySongId, librarySongs: groupedSongs });
  const colorHexesByGroup = getColorHexesByGroup({ targetPathsBySongId, librarySongs: groupedSongs });
  const biggestGroups = [...titlesByGroup].sort(([firstName, firstTitles], [secondName, secondTitles]) => secondTitles.length - firstTitles.length || firstName.localeCompare(secondName)).slice(0, PREVIEW_GROUP_COUNT);
  const ungroupedName = ungroupedSongs[0] ? targetPathsBySongId.get(ungroupedSongs[0].librarySongId)?.[0] : undefined;
  const groups = [
    ...biggestGroups.map(([groupName, titles]) => buildMyGroupPreviewGroup({ groupName, songCount: titles.length, folderColorHex: colorHexesByGroup.get(groupName) })),
    ...(ungroupedName === undefined ? [] : [{ groupName: getNameWithoutPrefix(ungroupedName), tagText: String(ungroupedSongs.length), songTitles: [], isUngrouped: true }]),
  ];
  return { groups, moreGroupsText: getMoreGroupsText({ layout: 'my-groups', moreGroupCount: titlesByGroup.size - biggestGroups.length }) };
}

function buildMyGroupPreviewGroup({ groupName, songCount, folderColorHex }: { groupName: string; songCount: number; folderColorHex: string | undefined }): LayoutPreviewGroup {
  return { groupName: getNameWithoutPrefix(groupName), tagText: String(songCount), songTitles: [], ...(folderColorHex === undefined ? {} : { folderColorHex }) };
}

/** Every song in a group carries the same colour, so the first one with a colour Sync knows names the folder's. */
function getColorHexesByGroup({ targetPathsBySongId, librarySongs }: { targetPathsBySongId: ReadonlyMap<string, readonly string[]>; librarySongs: readonly LibrarySongDetails[] }): Map<string, string> {
  const colorHexesByGroup = new Map<string, string>();
  for (const song of librarySongs) {
    const groupName = targetPathsBySongId.get(song.librarySongId)?.[0];
    const colorHex = getGroupColorHex(song.groupColorKey);
    if (groupName && colorHex && !colorHexesByGroup.has(groupName)) colorHexesByGroup.set(groupName, colorHex);
  }
  return colorHexesByGroup;
}

function getNameWithoutPrefix(groupName: string): string {
  return groupName.startsWith(CLASH_PREFIX) ? groupName.slice(CLASH_PREFIX.length) : groupName;
}

function getSongTitlesByGroup({ targetPathsBySongId, librarySongs }: { targetPathsBySongId: ReadonlyMap<string, readonly string[]>; librarySongs: readonly LibrarySongDetails[] }): Map<string, string[]> {
  const titlesByGroup = new Map<string, string[]>();
  for (const song of librarySongs) {
    const groupName = targetPathsBySongId.get(song.librarySongId)?.[0];
    if (groupName) titlesByGroup.set(groupName, [...(titlesByGroup.get(groupName) ?? []), song.title]);
  }
  return titlesByGroup;
}

function getMoreGroupsText({ layout, moreGroupCount }: { layout: FolderLayout; moreGroupCount: number }): string | undefined {
  if (moreGroupCount <= 0) return undefined;
  const nouns = MORE_GROUP_NOUNS_BY_LAYOUT[layout];
  return `+ ${String(moreGroupCount)} more ${moreGroupCount === 1 ? nouns.one : nouns.many}`;
}

export function getTrayStatus({ isSyncing, isPaused, songPlans }: { isSyncing: boolean; isPaused: boolean; songPlans: readonly SongPlan[] }): TrayStatus {
  if (isPaused) return 'paused';
  if (isSyncing) return 'syncing';
  return songPlans.every(isSettledSongPlan) ? 'synced' : 'needs-attention';
}
