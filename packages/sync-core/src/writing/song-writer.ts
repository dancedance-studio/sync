import { getChartHash } from '../ownership/chart-hash';
import { checkInstalledSong, type InstalledSongCheck } from '../ownership/installed-song-check';
import type { InstalledSong } from '../ownership/installed-songs';
import { getSyncFaultReasonOrNull, SYNC_FAULT_MESSAGES } from '../network/sync-fault-reason';
import type { StartedWrite } from '../ownership/started-writes';
import { getStepsKey } from '../ownership/steps-key';
import { buildSongFolderMarkerText, SONG_FOLDER_MARKER_FILE_NAME } from '../ownership/song-folder-marker';
import { SignedOutError } from '../dancedance-api/dancedance-api-types';
import type { SyncAction } from '../planner/sync-plan-types';
import type { KnownSong } from '../song-versions/known-song';
import { buildPlayerSsc } from '../ssc/player-ssc';
import { SongsFolderError, type SongsFolder } from '../songs-folder/songs-folder';
import { buildSongsPath, getNameKey, type SongsPath } from '../songs-folder/songs-path';
import { SongWriteError, toSongWriteError } from './song-write-error';

/** The music keeps one plain name in every song folder, so it never needs escaping inside the song file. */
export const MUSIC_BASE_NAME = 'music';
export const VIDEO_BASE_NAME = 'video';
/** Hidden from StepMania and most file browsers by the leading dot, while a song is being written. */
export const TEMPORARY_FOLDER_PREFIX = '.dancedance-new-';
/** The new song file, beside the old one until it takes its place. */
export const NEW_FILE_SUFFIX = '.dancedance-new';

/** A song's files on superstep, for one chart version. */
export interface SongFiles {
  sscText: string;
  /** Banner, background, jacket: the names the song file refers to. */
  images: readonly { fileName: string; bytes: Uint8Array }[];
}

/** Where song files come from: the superstep API client (task 9) implements this. */
export interface LibraryFiles {
  fetchSongFiles(options: { librarySongId: string; chartVersion: string }): Promise<SongFiles>;
}

export interface SongWriterDependencies {
  songsFolder: SongsFolder;
  libraryFiles: LibraryFiles;
  createId: () => string;
  getNow: () => string;
  /** What superstep says about a song, kept with the copy that is added. */
  getKnownSong?: (librarySongId: string) => KnownSong | undefined;
  /** Saves the note about a change just before the change is made, so a sync that is cut off can be put right later. */
  onWriteStart?: (startedWrite: StartedWrite) => Promise<void>;
  /** The error as it came, for a log that support reads; it can hold web addresses, so it is never for the screen. */
  onSongFailure?: (failure: { librarySongId: string; error: Error }) => void;
}

type AddAction = Extract<SyncAction, { kind: 'add' }>;
type UpdateAction = Extract<SyncAction, { kind: 'update' }>;

/** seenStepsKey: the steps the plan was made for, when they weren't as Sync wrote them (SyncAction). */
interface PlannedChange {
  songsFolder: SongsFolder;
  installedSong: InstalledSong;
  seenStepsKey: string | undefined;
}

/**
 * Everything is written into a hidden folder next to the target and renamed into place last, so the game never sees a
 * half-written song; if anything fails, the hidden folder is removed and the error says what the player can do.
 */
export async function addSong({ dependencies, action }: { dependencies: SongWriterDependencies; action: AddAction }): Promise<InstalledSong> {
  const { songsFolder } = dependencies;
  const installId = dependencies.createId();
  const [groupName, folderName] = action.to;
  if (groupName === undefined || folderName === undefined) throw new SongWriteError({ failure: 'other', message: 'A song can only be added as a group and a song folder. This is a bug in Sync; please report it.' });
  const temporaryPath = getTemporaryFolderPath({ groupName, installId });
  try {
    await dependencies.onWriteStart?.({ installId, groupName, installedSong: null, partyFolder: null });
    const files = await fetchFiles({ dependencies, librarySongId: action.librarySongId, chartVersion: action.chartVersion });
    const musicFileName = await songsFolder.copyMusic({ sourceId: action.audio.sourceId, folder: temporaryPath, baseName: MUSIC_BASE_NAME });
    const videoFileName = action.audio.videoSourceId === null ? null : await songsFolder.copyVideo({ sourceId: action.audio.videoSourceId, folder: temporaryPath, baseName: VIDEO_BASE_NAME });
    const music = { fileName: musicFileName, shiftSeconds: action.audio.shiftSeconds, videoFileName };
    const sscFileName = `${folderName}.ssc`;
    const sscText = buildPlayerSsc({ sscText: files.sscText, musicFileName, shiftSeconds: music.shiftSeconds, videoFileName });
    await writeImages({ songsFolder, folder: temporaryPath, files });
    await songsFolder.writeText({ path: [...temporaryPath, sscFileName], text: sscText });
    const known = dependencies.getKnownSong?.(action.librarySongId);
    const installedSong: InstalledSong = { librarySongId: action.librarySongId, chartVersion: action.chartVersion, installId, folderPath: action.to, chartHashesByFileName: { [sscFileName]: getChartHash(sscText) }, music, installedAt: dependencies.getNow(), ...(known ? { known } : {}) };
    await songsFolder.writeText({ path: [...temporaryPath, SONG_FOLDER_MARKER_FILE_NAME], text: buildSongFolderMarkerText(installedSong) });
    await dependencies.onWriteStart?.({ installId, groupName, installedSong, partyFolder: null });
    await songsFolder.rename({ from: temporaryPath, to: action.to });
    return installedSong;
  } catch (error) {
    await removeQuietly({ songsFolder, path: temporaryPath });
    throw toSongWriteError(error);
  }
}

/** Named by the install's own id, so no folder of the player and no other install ever has this path. */
export function getTemporaryFolderPath({ groupName, installId }: { groupName: string; installId: string }): SongsPath {
  return buildSongsPath(groupName, `${TEMPORARY_FOLDER_PREFIX}${installId}`);
}

/** New steps for an installed song: same music, same shift; the old song file is swapped for the new one last. */
export async function updateSong({ dependencies, action, installedSong }: { dependencies: SongWriterDependencies; action: UpdateAction; installedSong: InstalledSong }): Promise<InstalledSong> {
  const { songsFolder } = dependencies;
  const change: PlannedChange = { songsFolder, installedSong, seenStepsKey: action.seenStepsKey };
  await checkStepsMayChange(change);
  try {
    const files = await fetchFiles({ dependencies, librarySongId: action.librarySongId, chartVersion: action.chartVersion });
    // The download can take long, and nothing of a song that changed meanwhile is written, not even its pictures.
    const sscFileName = getUpdatedSscFileName({ action, check: await checkStepsMayChange(change) });
    const sscText = buildPlayerSsc({ sscText: files.sscText, musicFileName: installedSong.music.fileName, shiftSeconds: installedSong.music.shiftSeconds, videoFileName: installedSong.music.videoFileName ?? null });
    const updatedSong: InstalledSong = { ...installedSong, chartVersion: action.chartVersion, chartHashesByFileName: { [sscFileName]: getChartHash(sscText) } };
    await writeImages({ songsFolder, folder: action.at, files });
    await dependencies.onWriteStart?.({ installId: installedSong.installId, groupName: action.at[0] ?? '', installedSong: updatedSong, partyFolder: null });
    await replaceSteps({ change, path: [...action.at, sscFileName], text: sscText });
    await removeOldChartFiles({ songsFolder, installedSong, keptFileName: sscFileName });
    return updatedSong;
  } catch (error) {
    throw toSongWriteError(error);
  }
}

/** The steps are named after their folder, unless the player has steps of their own under that name. */
function getUpdatedSscFileName({ action, check }: { action: UpdateAction; check: InstalledSongCheck }): string {
  const sscFileName = `${action.at.at(-1) ?? 'song'}.ssc`;
  const isNameTaken = (check.addedFileNames ?? []).some((fileName) => getNameKey(fileName) === getNameKey(sscFileName));
  return isNameTaken ? (Object.keys(check.installedSong.chartHashesByFileName)[0] ?? sscFileName) : sscFileName;
}

export async function moveSong({ dependencies, installedSong, to, seenStepsKey }: { dependencies: SongWriterDependencies; installedSong: InstalledSong; to: SongsPath; seenStepsKey?: string }): Promise<InstalledSong> {
  const { songsFolder } = dependencies;
  await checkStepsMayChange({ songsFolder, installedSong, seenStepsKey });
  const movedSong: InstalledSong = { ...installedSong, folderPath: to };
  try {
    await dependencies.onWriteStart?.({ installId: installedSong.installId, groupName: to[0] ?? '', installedSong: movedSong, partyFolder: null });
    await songsFolder.rename({ from: installedSong.folderPath, to });
    return movedSong;
  } catch (error) {
    throw toSongWriteError(error);
  }
}

export async function removeSong({ songsFolder, installedSong, seenStepsKey }: { songsFolder: SongsFolder; installedSong: InstalledSong; seenStepsKey?: string }): Promise<void> {
  await checkStepsMayChange({ songsFolder, installedSong, seenStepsKey });
  try {
    await songsFolder.removeFolder(installedSong.folderPath);
  } catch (error) {
    throw toSongWriteError(error);
  }
}

/**
 * Asked right before every change. The plan can be minutes old by then, so only the steps it was made for may go, or
 * the ones Sync wrote itself; anything else is a newer edit of the player.
 */
async function checkStepsMayChange({ songsFolder, installedSong, seenStepsKey }: PlannedChange): Promise<InstalledSongCheck> {
  const check = await checkInstalledSong({ songsFolder, installedSong });
  const isStepsKeyExpected = check.stepsKey === getStepsKey(installedSong.chartHashesByFileName) || check.stepsKey === seenStepsKey;
  if (check.stepsKey !== undefined && isStepsKeyExpected) return check;
  throw new SongWriteError({ failure: 'not-ours', message: `${installedSong.folderPath.join(' / ')} changed while syncing, so Sync left it alone. Sync again to see what to do.` });
}

async function fetchFiles({ dependencies, librarySongId, chartVersion }: { dependencies: SongWriterDependencies; librarySongId: string; chartVersion: string }): Promise<SongFiles> {
  try {
    return await dependencies.libraryFiles.fetchSongFiles({ librarySongId, chartVersion });
  } catch (error) {
    throw new SongWriteError({ failure: 'download-failed', message: getDownloadFailedMessage(error), cause: error });
  }
}

function getDownloadFailedMessage(error: unknown): string {
  const reason = getSyncFaultReasonOrNull(error);
  if (reason !== null) return SYNC_FAULT_MESSAGES[reason];
  return error instanceof SignedOutError ? error.message : 'The steps couldn’t be downloaded from superstep. Sync again.';
}

async function writeImages({ songsFolder, folder, files }: { songsFolder: SongsFolder; folder: SongsPath; files: SongFiles }): Promise<void> {
  for (const image of files.images) {
    const path = [...folder, ...buildSongsPath(image.fileName)];
    // An update brings all pictures again, and most of the time none of them changed.
    if (await songsFolder.hasSameBytes?.({ path, bytes: image.bytes })) continue;
    await songsFolder.writeBytes({ path, bytes: image.bytes });
  }
}

/** Written beside the old file first, so a full disk leaves the old song file as it was. */
async function replaceSteps({ change, path, text }: { change: PlannedChange; path: SongsPath; text: string }): Promise<void> {
  const { songsFolder } = change;
  const newPath = [...path.slice(0, -1), `${path.at(-1) ?? ''}${NEW_FILE_SUFFIX}`];
  await songsFolder.writeText({ path: newPath, text });
  try {
    await checkStepsMayChange(change);
    await songsFolder.removeFile(path);
  } catch (error) {
    // Left there, the next sync could take the new file for an update that was cut off, and finish it. Why the old steps stay matters more.
    await songsFolder.removeFile(newPath).catch(() => undefined);
    throw error;
  }
  await songsFolder.rename({ from: newPath, to: path });
}

async function removeOldChartFiles({ songsFolder, installedSong, keptFileName }: { songsFolder: SongsFolder; installedSong: InstalledSong; keptFileName: string }): Promise<void> {
  const oldFileNames = Object.keys(installedSong.chartHashesByFileName).filter((fileName) => fileName !== keptFileName);
  for (const fileName of oldFileNames) await songsFolder.removeFile([...installedSong.folderPath, ...buildSongsPath(fileName)]);
}

export async function removeQuietly({ songsFolder, path }: { songsFolder: SongsFolder; path: SongsPath }): Promise<void> {
  try {
    await songsFolder.removeFolder(path);
  } catch (error) {
    // The original failure matters more; a leftover hidden folder is cleaned up by the next sync.
    if (!(error instanceof SongsFolderError)) throw error;
  }
}
