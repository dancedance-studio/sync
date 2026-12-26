import type { InstalledAddon } from '../addons/addon-client';
import type { AudioFingerprint } from '../audio-matching/audio-match';
import { findAudioForSong, type AudioSearchResult, type DownloadAddonFile } from '../audio-sources/audio-search';
import type { MusicIndex } from '../audio-sources/music-library';
import type { FolderLayout } from '../layout/folder-layout';
import { getPlayerGroupNames } from '../layout/player-groups';
import { checkInstalledSongs, type InstalledSongCheck } from '../ownership/installed-song-check';
import type { InstalledSongsRecord } from '../ownership/installed-songs';
import { checkPartyFolders, getOwnSongFolderKeys, type PartyFolderCheck } from '../ownership/party-folders';
import type { HttpClient } from '../network/http-client';
import { getSyncFaultReasonOrNull, SYNC_FAULT_MESSAGES } from '../network/sync-fault-reason';
import type { AudioMatch, PlayerChoices, SyncPlan } from '../planner/sync-plan-types';
import { buildSyncPlan } from '../planner/sync-planner';
import { buildKnownSong, withKnownSongs, withoutWithdrawnMakers, type KnownSong } from '../song-versions/known-song';
import { getVersionsInGame } from '../song-versions/versions-in-game';
import { buildWithdrawalsBySongId, type VersionWithdrawal, type WithdrawnSongIds } from '../song-versions/version-withdrawal';
import type { SongsFolder } from '../songs-folder/songs-folder';
import { buildSongsPath, getNameKey } from '../songs-folder/songs-path';
import { SignedOutError, type SyncPartyList, type LibrarySongDetails } from '../dancedance-api/dancedance-api-types';
import { buildAddonSongFacts } from '../dancedance-api/dancedance-client';
import { recoverInterruptedWrites } from '../writing/interrupted-writes';
import { buildActivitySongOrNull } from '../song-versions/activity-song';
import type { LibraryFiles, SongWriterDependencies } from '../writing/song-writer';
import { getSongFailures, type SongFailure } from './song-failures';
import { carryOutSyncPlan, type ActivityEvent, type SyncProgress } from '../writing/sync-executor';

/** Where the player's installed-songs record is kept: IndexedDB on the website, a JSON file in the app. */
export interface RecordStore {
  load(): Promise<InstalledSongsRecord>;
  save(record: InstalledSongsRecord): Promise<void>;
}

/** The parts of the superstep client a sync needs. */
export interface SyncLibrary extends LibraryFiles {
  fetchLibrary(): Promise<LibrarySongDetails[]>;
  fetchFingerprint(librarySongId: string): Promise<AudioFingerprint>;
  /** The party lists the player syncs; null from a site without party lists. A library without it syncs no party folders. */
  fetchPartyLists?(): Promise<SyncPartyList[] | null>;
  /** The versions the team hid or removed, whose maker Sync forgets; null from a site without that list. */
  fetchWithdrawnSongIds?(): Promise<WithdrawnSongIds | null>;
}

export interface SyncPorts {
  songsFolder: SongsFolder;
  library: SyncLibrary;
  recordStore: RecordStore;
  httpClient: HttpClient;
  /** Decodes the file and matches it against this song's fingerprint, off the main thread. */
  checkAudioSource: (options: { sourceId: string; fingerprint: AudioFingerprint }) => Promise<AudioMatch>;
  downloadAddonFile: DownloadAddonFile;
  createId: () => string;
  getNow: () => string;
  /**
   * True when no other sync can be using this record while this one runs (the app runs once, and one sync at a time).
   * Only then does Sync remove hidden folders that a cut-off sync left behind; leave it out when it isn't certain.
   */
  isOnlySync?: boolean;
  /** The error a song failed with, as it came, for a log that support reads; it can hold web addresses. */
  onSongFailure?: SongWriterDependencies['onSongFailure'];
}

export interface SyncSettings {
  layout: FolderLayout;
  shouldUpdateAutomatically: boolean;
  choices: PlayerChoices;
  pickedSourceIdsBySongId: ReadonlyMap<string, string>;
  musicIndex: MusicIndex | null;
  addons: readonly InstalledAddon[];
}

export type SyncPhase = { kind: 'reading-library' } | { kind: 'finding-audio'; librarySongId: string; doneSongCount: number; totalSongCount: number } | { kind: 'writing'; progress: SyncProgress };

export interface SyncOutcome {
  librarySongs: LibrarySongDetails[];
  /** The party lists the player syncs; null when the site didn't say, and the party folders were left as they are. */
  partyLists: SyncPartyList[] | null;
  /** The plan as it stands after the sync: every song's status now. */
  finalPlan: SyncPlan;
  audioResultsBySongId: ReadonlyMap<string, AudioSearchResult>;
  /** The copies this sync left undone, for their rows and the head; missing from outcomes made without them. */
  songFailures?: readonly SongFailure[];
  events: ActivityEvent[];
  record: InstalledSongsRecord;
  /**
   * The versions the team hid or removed, and which of the two it was. The rows and the record already forgot who made
   * them; withRemovedVersionsForgotten takes the removed ones out of the saved Activity too.
   */
  withdrawalsBySongId?: ReadonlyMap<string, VersionWithdrawal>;
}

/**
 * One whole sync: read the library, check what is installed, find audio for the songs that need it, plan, carry the
 * plan out, and plan again to report every song's status. The website and the desktop app both run this.
 */
export async function runSync({ ports, settings: givenSettings, onPhase }: { ports: SyncPorts; settings: SyncSettings; onPhase?: (phase: SyncPhase) => void }): Promise<SyncOutcome> {
  onPhase?.({ kind: 'reading-library' });
  const [savedRecord, { librarySongs, partyLists, withdrawalsBySongId, wasWithdrawnListSent }] = await Promise.all([ports.recordStore.load(), fetchSongs(ports.library)]);
  const recoveredRecord = await recoverInterruptedWrites({ songsFolder: ports.songsFolder, isOnlySync: ports.isOnlySync === true, record: savedRecord });
  const partySongs = partyLists && partyLists.flatMap((partyList) => partyList.songs);
  const record = withKnownSongs({ record: recoveredRecord, answer: { librarySongs, partySongs, withdrawalsBySongId, wasWithdrawnListSent } });
  const sentSongsById = new Map([...(partySongs ?? []), ...librarySongs].map((song) => [song.librarySongId, song]));
  const getKnownSong = (librarySongId: string): KnownSong | undefined => {
    const song = sentSongsById.get(librarySongId);
    return song && buildKnownSong(song);
  };
  if (record !== savedRecord) await ports.recordStore.save(record);
  const songs = { librarySongs, partyLists };
  const checks = await checkInstalledSongs({ songsFolder: ports.songsFolder, record });
  const settings: SyncSettings = { ...givenSettings, choices: withStepsKeys({ choices: givenSettings.choices, checks }) };
  const partyFolderChecks = await checkPartyFolders({ songsFolder: ports.songsFolder, record });
  const songsNeedingAudio = getSongsNeedingAudio({ librarySongs, partyLists, checks, partyFolderChecks });
  const { audioResultsBySongId, unansweredSongIds } = await findAudioForSongsThatNeedIt({ ports, settings, songsNeedingAudio, onPhase });
  const plan = await buildPlan({ ports, settings, songs, record, checks, partyFolderChecks, audioResultsBySongId });
  const result = await carryOutSyncPlan({ plan, record, dependencies: { songsFolder: ports.songsFolder, libraryFiles: ports.library, createId: ports.createId, getNow: ports.getNow, getKnownSong, onSongFailure: ports.onSongFailure }, onRecordChange: (changed) => ports.recordStore.save(changed), onWriteStart: (changed) => ports.recordStore.save(changed), onProgress: (progress) => onPhase?.({ kind: 'writing', progress }) });
  await ports.recordStore.save(result.record);
  const finalChecks = await checkInstalledSongs({ songsFolder: ports.songsFolder, record: result.record });
  const finalPartyFolderChecks = await checkPartyFolders({ songsFolder: ports.songsFolder, record: result.record });
  const finalPlan = await buildPlan({ ports, settings, songs, record: result.record, checks: finalChecks, partyFolderChecks: finalPartyFolderChecks, audioResultsBySongId });
  const events = [...buildUnansweredSongEvents({ unansweredSongIds, record, finalPlan, getKnownSong, at: ports.getNow() }), ...result.events];
  return { librarySongs, partyLists, finalPlan, audioResultsBySongId, songFailures: getSongFailures({ events, finalPlan, unansweredSongIds }), events, record: result.record, withdrawalsBySongId };
}

/** The writer never got to these songs, so their Activity lines are made here. */
function buildUnansweredSongEvents({ unansweredSongIds, record, finalPlan, getKnownSong, at }: { unansweredSongIds: ReadonlySet<string>; record: InstalledSongsRecord; finalPlan: SyncPlan; getKnownSong: (librarySongId: string) => KnownSong | undefined; at: string }): ActivityEvent[] {
  const versionsInGame = getVersionsInGame(record);
  const layoutSongIds = new Set(finalPlan.songPlans.map((songPlan) => songPlan.librarySongId));
  return [...unansweredSongIds].map((librarySongId) => {
    const song = buildActivitySongOrNull({ librarySongId, song: getKnownSong(librarySongId), folderName: undefined, versionsInGame });
    const partyListId = layoutSongIds.has(librarySongId) ? undefined : finalPlan.partyFolderPlans?.find(({ songPlans }) => songPlans.some((songPlan) => songPlan.librarySongId === librarySongId))?.partyListId;
    return { librarySongId, kind: 'failed', at, folderPath: [], failure: 'download-failed', message: SYNC_FAULT_MESSAGES['our-error'], reason: 'our-error', isInGame: false, ...(partyListId === undefined ? {} : { partyListId }), ...(song ? { song } : {}) };
  });
}

/** A press that came without its steps is about the ones at the start of the sync, never about an edit made during it. */
function withStepsKeys({ choices, checks }: { choices: PlayerChoices; checks: readonly InstalledSongCheck[] }): PlayerChoices {
  const currentStepsKeys = checks.flatMap(({ installedSong, stepsKey }) => (stepsKey === undefined ? [] : [[installedSong.librarySongId, stepsKey] as const]));
  return { ...choices, stepsKeysBySongId: new Map([...currentStepsKeys, ...(choices.stepsKeysBySongId ?? [])]) };
}

interface FetchedSongs {
  librarySongs: LibrarySongDetails[];
  partyLists: SyncPartyList[] | null;
  withdrawalsBySongId: ReadonlyMap<string, VersionWithdrawal>;
  wasWithdrawnListSent: boolean;
}

async function fetchSongs(library: SyncLibrary): Promise<FetchedSongs> {
  const [librarySongs, partyLists, withdrawnSongIds] = await Promise.all([library.fetchLibrary(), fetchPartyListsOrUnknown(library), fetchWithdrawnSongIdsOrNull(library)]);
  const sentSongs = [...librarySongs, ...(partyLists ?? []).flatMap((partyList) => partyList.songs)];
  const withdrawalsBySongId = buildWithdrawalsBySongId({ withdrawnSongIds, sentSongs });
  return {
    librarySongs: withoutWithdrawnMakers({ songs: librarySongs, withdrawalsBySongId }),
    partyLists: partyLists && partyLists.map((partyList) => ({ ...partyList, songs: withoutWithdrawnMakers({ songs: partyList.songs, withdrawalsBySongId }) })),
    withdrawalsBySongId,
    wasWithdrawnListSent: withdrawnSongIds !== null,
  };
}

/** Without an answer nothing is forgotten and the sync goes on: the next one asks again. */
async function fetchWithdrawnSongIdsOrNull(library: SyncLibrary): Promise<WithdrawnSongIds | null> {
  try {
    return (await library.fetchWithdrawnSongIds?.()) ?? null;
  } catch (error) {
    if (error instanceof SignedOutError) throw error;
    return null;
  }
}

/**
 * A party list Sync couldn't read hasn't ended, so its folder stays until the site says the list is gone; only being
 * signed out stops the sync, as it does for the library.
 */
async function fetchPartyListsOrUnknown(library: SyncLibrary): Promise<SyncPartyList[] | null> {
  if (!library.fetchPartyLists) return null;
  try {
    return await library.fetchPartyLists();
  } catch (error) {
    if (error instanceof SignedOutError) throw error;
    return null;
  }
}

/**
 * Only songs that aren't (still) in the game need audio; installed songs keep the music they have. A party song needs
 * it for each list that has no copy yet, but is searched once, even when it is in the library and in several lists. A
 * hidden song has nothing on superstep that music could be checked against.
 */
function getSongsNeedingAudio(options: { librarySongs: readonly LibrarySongDetails[]; partyLists: readonly SyncPartyList[] | null; checks: readonly InstalledSongCheck[]; partyFolderChecks: readonly PartyFolderCheck[] }): LibrarySongDetails[] {
  const installedSongIds = getInstalledSongIds(options.checks);
  const installedCopyIdsByPartyListId = new Map(options.partyFolderChecks.map((folderCheck) => [folderCheck.partyListId, getInstalledSongIds(folderCheck.checks)]));
  const songsById = new Map<string, LibrarySongDetails>();
  for (const song of options.librarySongs.filter((librarySong) => !installedSongIds.has(librarySong.librarySongId))) songsById.set(song.librarySongId, song);
  for (const partyList of options.partyLists ?? []) {
    const installedCopyIds = installedCopyIdsByPartyListId.get(partyList.partyListId) ?? new Set<string>();
    for (const song of partyList.songs.filter((partySong) => !partySong.hidden && !installedCopyIds.has(partySong.librarySongId) && !songsById.has(partySong.librarySongId))) songsById.set(song.librarySongId, song);
  }
  return [...songsById.values()];
}

function getInstalledSongIds(checks: readonly InstalledSongCheck[]): Set<string> {
  return new Set(checks.filter((check) => check.state === 'intact' || check.state === 'edited').map((check) => check.installedSong.librarySongId));
}

interface AudioSearchResults {
  audioResultsBySongId: Map<string, AudioSearchResult>;
  /** The songs superstep gave an error for, so nobody could look for their audio. */
  unansweredSongIds: Set<string>;
}

async function findAudioForSongsThatNeedIt(options: { ports: SyncPorts; settings: SyncSettings; songsNeedingAudio: readonly LibrarySongDetails[]; onPhase?: (phase: SyncPhase) => void }): Promise<AudioSearchResults> {
  const { songsNeedingAudio } = options;
  const audioResultsBySongId = new Map<string, AudioSearchResult>();
  const unansweredSongIds = new Set<string>();
  for (const [index, song] of songsNeedingAudio.entries()) {
    options.onPhase?.({ kind: 'finding-audio', librarySongId: song.librarySongId, doneSongCount: index, totalSongCount: songsNeedingAudio.length });
    const result = await findAudioForLibrarySong({ ports: options.ports, settings: options.settings, song, onUnanswered: () => { unansweredSongIds.add(song.librarySongId); } });
    audioResultsBySongId.set(song.librarySongId, result);
  }
  return { audioResultsBySongId, unansweredSongIds };
}

async function findAudioForLibrarySong({ ports, settings, song, onUnanswered }: { ports: SyncPorts; settings: SyncSettings; song: LibrarySongDetails; onUnanswered: () => void }): Promise<AudioSearchResult> {
  if (!song.hasFingerprint) return { match: { kind: 'not-found', isWaitingForAddon: false }, addonMessages: ['superstep has no sound fingerprint for this song yet, so its audio can’t be checked.'], pageLinks: [] };
  const fingerprint = await fetchFingerprintOrFailure({ library: ports.library, librarySongId: song.librarySongId });
  if (fingerprint instanceof Error) {
    onUnanswered();
    ports.onSongFailure?.({ librarySongId: song.librarySongId, error: fingerprint });
    return { match: { kind: 'not-found', isWaitingForAddon: false }, addonMessages: [fingerprint.message], pageLinks: [] };
  }
  return findAudioForSong({
    song: { librarySongId: song.librarySongId, ...buildAddonSongFacts(song) },
    pickedSourceId: settings.pickedSourceIdsBySongId.get(song.librarySongId) ?? null,
    musicIndex: settings.musicIndex,
    addons: settings.addons,
    httpClient: ports.httpClient,
    checkAudioSource: ({ sourceId }) => ports.checkAudioSource({ sourceId, fingerprint }),
    downloadAddonFile: ports.downloadAddonFile,
  });
}

/**
 * A song can leave superstep between the list and its files. An answer that is wrong for one song only leaves that song
 * out until the next sync; without a network or signed out, every song would fail, so those still stop the sync.
 */
async function fetchFingerprintOrFailure({ library, librarySongId }: { library: SyncLibrary; librarySongId: string }): Promise<AudioFingerprint | Error> {
  try {
    return await library.fetchFingerprint(librarySongId);
  } catch (error) {
    if (error instanceof Error && getSyncFaultReasonOrNull(error) === 'our-error') return error;
    throw error;
  }
}

async function buildPlan(options: {
  ports: SyncPorts;
  settings: SyncSettings;
  songs: { librarySongs: LibrarySongDetails[]; partyLists: SyncPartyList[] | null };
  record: InstalledSongsRecord;
  checks: InstalledSongCheck[];
  partyFolderChecks: PartyFolderCheck[];
  audioResultsBySongId: ReadonlyMap<string, AudioSearchResult>;
}): Promise<SyncPlan> {
  return buildSyncPlan({
    librarySongs: options.songs.librarySongs,
    partyLists: options.songs.partyLists,
    record: options.record,
    checks: options.checks,
    partyFolderChecks: options.partyFolderChecks,
    audioMatchesBySongId: new Map([...options.audioResultsBySongId].map(([librarySongId, result]) => [librarySongId, result.match])),
    layout: options.settings.layout,
    playerGroupNames: await getPlayerGroupNames({ songsFolder: options.ports.songsFolder, record: options.record }),
    foreignFolderNamesByGroupKey: await getForeignFolderNamesByGroupKey({ songsFolder: options.ports.songsFolder, record: options.record }),
    choices: options.settings.choices,
    shouldUpdateAutomatically: options.settings.shouldUpdateAutomatically,
  });
}

/** Folders inside our groups that aren't ours (the player put them there); new songs never take their names. */
async function getForeignFolderNamesByGroupKey({ songsFolder, record }: { songsFolder: SongsFolder; record: InstalledSongsRecord }): Promise<Map<string, string[]>> {
  const ownFolderKeys = getOwnSongFolderKeys(record);
  const namesByGroupKey = new Map<string, string[]>();
  for (const groupName of record.ownedGroupNames) {
    const entries = await songsFolder.listEntries(buildSongsPath(groupName));
    const foreignNames = entries.filter((entry) => !ownFolderKeys.has(`${getNameKey(groupName)}/${getNameKey(entry.name)}`)).map((entry) => entry.name);
    namesByGroupKey.set(getNameKey(groupName), foreignNames);
  }
  return namesByGroupKey;
}
