import { getChartHash } from '../ownership/chart-hash';
import { checkInstalledSong } from '../ownership/installed-song-check';
import { findInstalledSong, withInstalledSong, withOwnedGroup, type InstalledSong, type InstalledSongsRecord } from '../ownership/installed-songs';
import { buildPartyFolderSongsRecord, withPartyFolder } from '../ownership/party-folders';
import { getStartedWrites, withStartedWrites, type StartedWrite } from '../ownership/started-writes';
import { SongsFolderError, type SongsFolder } from '../songs-folder/songs-folder';
import { getNameKey } from '../songs-folder/songs-path';
import { finishReplacingPictures, NEW_FILE_SUFFIX, withSuffix } from './replaced-pictures';
import { getTemporaryFolderPath } from './song-writer';

interface RecoveryOptions {
  songsFolder: SongsFolder;
  /**
   * Whether no other sync can be using this record now. Without it Sync can't tell a hidden folder that was left behind
   * from one that is being written, so it changes nothing in the game and only brings its record up to date.
   */
  isOnlySync: boolean;
}

/**
 * Puts right what a sync that was ended, or failed, in the middle left behind, from the notes it saved itself
 * (StartedWrite): songs that did get in place are in the record again, and its own hidden folders go. Folders without a
 * note are never touched: they could be the player's, or another sync's.
 */
export async function recoverInterruptedWrites({ record, ...options }: RecoveryOptions & { record: InstalledSongsRecord }): Promise<InstalledSongsRecord> {
  let currentRecord = record;
  const openWrites: StartedWrite[] = [];
  for (const startedWrite of getStartedWrites(record)) {
    if (startedWrite.installedSong) currentRecord = await withSongInPlace({ options, record: currentRecord, startedWrite, installedSong: startedWrite.installedSong });
    if (startedWrite.installedSong && options.isOnlySync) await finishPicturesOf({ songsFolder: options.songsFolder, installedSong: startedWrite.installedSong });
    const hasUnnamedSteps = startedWrite.installedSong !== null && options.isOnlySync && (await hasUnnamedNewSteps({ songsFolder: options.songsFolder, installedSong: startedWrite.installedSong }));
    if (hasUnnamedSteps) openWrites.push(startedWrite);
    if (!(await hasTemporaryFolder({ songsFolder: options.songsFolder, startedWrite }))) continue;
    // Songs only go into groups that are Sync's or didn't exist yet, so the hidden folder's group is Sync's too.
    currentRecord = withOwnedGroup({ record: currentRecord, groupName: startedWrite.groupName });
    if (!(await isTemporaryFolderRemoved({ options, startedWrite })) && !hasUnnamedSteps) openWrites.push(startedWrite);
  }
  return withStartedWrites({ record: currentRecord, startedWrites: openWrites });
}

/**
 * The record takes the song over only when the copy it knows is not as Sync wrote it and the noted one carries this
 * install's own marker. At the same place the steps must also be exactly the ones Sync was writing: anything else there
 * is the player's edit, which stays theirs.
 */
async function withSongInPlace({ options, record, startedWrite, installedSong }: { options: RecoveryOptions; record: InstalledSongsRecord; startedWrite: StartedWrite; installedSong: InstalledSong }): Promise<InstalledSongsRecord> {
  const { songsFolder } = options;
  const { partyFolder } = startedWrite;
  const songsRecord = partyFolder ? buildPartyFolderSongsRecord({ record, partyListId: partyFolder.partyListId }) : record;
  const recordedSong = findInstalledSong({ record: songsRecord, librarySongId: installedSong.librarySongId });
  const recordedState = recordedSong ? (await checkInstalledSong({ songsFolder, installedSong: recordedSong })).state : 'missing';
  if (recordedState === 'intact') return record;
  if (options.isOnlySync) await finishReplacingSteps({ songsFolder, installedSong });
  const { state } = await checkInstalledSong({ songsFolder, installedSong });
  if (state !== 'intact' && !(state === 'edited' && recordedState !== 'edited')) return record;
  const songsRecordWithSong = withInstalledSong({ record: songsRecord, installedSong });
  const recordWithSong = partyFolder ? withPartyFolder({ record, partyFolder: { ...partyFolder, installedSongs: songsRecordWithSong.installedSongs } }) : songsRecordWithSong;
  return withOwnedGroup({ record: recordWithSong, groupName: startedWrite.groupName });
}

/** Cut off between removing the old steps and naming the new ones: the new file is there, whole, under its other name. */
async function finishReplacingSteps({ songsFolder, installedSong }: { songsFolder: SongsFolder; installedSong: InstalledSong }): Promise<void> {
  if ((await checkInstalledSong({ songsFolder, installedSong })).state !== 'edited') return;
  for (const [fileName, chartHash] of Object.entries(installedSong.chartHashesByFileName)) {
    const newPath = [...installedSong.folderPath, `${fileName}${NEW_FILE_SUFFIX}`];
    const newText = await songsFolder.readText(newPath);
    if (newText === null || getChartHash(newText) !== chartHash) continue;
    // A rename never replaces a file, so steps that are still there stay as they are.
    await songsFolder.rename({ from: newPath, to: [...installedSong.folderPath, fileName] }).catch(ignoreFolderError);
  }
}

/** The new steps couldn't get their name (a program held them open), so the note stays and the next sync tries again. */
async function hasUnnamedNewSteps({ songsFolder, installedSong }: { songsFolder: SongsFolder; installedSong: InstalledSong }): Promise<boolean> {
  if ((await checkInstalledSong({ songsFolder, installedSong })).state !== 'edited') return false;
  for (const [fileName, chartHash] of Object.entries(installedSong.chartHashesByFileName)) {
    const path = [...installedSong.folderPath, fileName];
    const newText = await songsFolder.readText(withSuffix({ path, suffix: NEW_FILE_SUFFIX }));
    if (newText !== null && getChartHash(newText) === chartHash && (await songsFolder.readText(path)) === null) return true;
  }
  return false;
}

/** Also for a song that gets no update now (the player edited its steps since), so its picture isn't missing until one comes. */
async function finishPicturesOf({ songsFolder, installedSong }: { songsFolder: SongsFolder; installedSong: InstalledSong }): Promise<void> {
  const { state } = await checkInstalledSong({ songsFolder, installedSong });
  if (state === 'missing' || state === 'not-ours') return;
  await finishReplacingPictures({ songsFolder, folder: installedSong.folderPath }).catch(ignoreFolderError);
}

async function hasTemporaryFolder({ songsFolder, startedWrite }: { songsFolder: SongsFolder; startedWrite: StartedWrite }): Promise<boolean> {
  const [groupName = '', folderName = ''] = getTemporaryFolderPath(startedWrite);
  return (await songsFolder.listEntries([groupName])).some((entry) => entry.isFolder && getNameKey(entry.name) === getNameKey(folderName));
}

async function isTemporaryFolderRemoved({ options, startedWrite }: { options: RecoveryOptions; startedWrite: StartedWrite }): Promise<boolean> {
  if (!options.isOnlySync) return false;
  return options.songsFolder.removeFolder(getTemporaryFolderPath(startedWrite)).then(() => true, (error: unknown) => {
    ignoreFolderError(error);
    return false;
  });
}

/** What can't be put right now (StepMania holds the folder) is tried again at the next sync. */
function ignoreFolderError(error: unknown): void {
  if (!(error instanceof SongsFolderError)) throw error;
}
