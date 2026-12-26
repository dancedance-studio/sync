import type { SongsFolder } from '../songs-folder/songs-folder';
import { buildSongsPath, getNameKey, type SongsPath } from '../songs-folder/songs-path';
import type { InstalledSong, InstalledSongsRecord } from './installed-songs';
import { isMarkerOf, parseSongFolderMarker, SONG_FOLDER_MARKER_FILE_NAME } from './song-folder-marker';
import { getStepsKey, readStepsHashes } from './steps-key';

/**
 * - `intact`: ours, as Sync wrote it.
 * - `edited`: ours, but the player changed a chart file; Sync won't overwrite it unless the player asks.
 * - `missing`: the folder is gone (the player deleted or moved it).
 * - `not-ours`: a folder is there, but its marker doesn't match: the player replaced it. Never touch it again.
 */
export type InstalledSongState = 'intact' | 'edited' | 'missing' | 'not-ours';

export interface InstalledSongCheck {
  installedSong: InstalledSong;
  state: InstalledSongState;
  editedFileNames: string[];
  /** Steps files the player put beside Sync's. Updates go on, as they never touch these, but nothing removes them unasked. */
  addedFileNames?: string[];
  /** The folder's steps at this moment (getStepsKey); missing when the folder is gone or isn't ours. */
  stepsKey?: string;
}

export async function checkInstalledSongs({ songsFolder, record }: { songsFolder: SongsFolder; record: InstalledSongsRecord }): Promise<InstalledSongCheck[]> {
  return Promise.all(record.installedSongs.map((installedSong) => checkInstalledSong({ songsFolder, installedSong })));
}

export async function checkInstalledSong({ songsFolder, installedSong }: { songsFolder: SongsFolder; installedSong: InstalledSong }): Promise<InstalledSongCheck> {
  const folderPath = installedSong.folderPath;
  if (!(await isFolderPresent({ songsFolder, folderPath }))) return { installedSong, state: 'missing', editedFileNames: [] };
  const markerText = await songsFolder.readText(buildSongsPath(...folderPath, SONG_FOLDER_MARKER_FILE_NAME));
  const marker = markerText === null ? null : parseSongFolderMarker(markerText);
  if (!isMarkerOf({ marker, installedSong })) return { installedSong, state: 'not-ours', editedFileNames: [] };
  const writtenHashes = installedSong.chartHashesByFileName;
  const currentHashes = await readStepsHashes({ songsFolder, folderPath, writtenFileNames: Object.keys(writtenHashes) });
  // A chart file that is missing counts as edited too: the player removed steps on purpose.
  const editedFileNames = Object.keys(writtenHashes).filter((fileName) => currentHashes[fileName] !== writtenHashes[fileName]);
  const addedFileNames = Object.keys(currentHashes).filter((fileName) => !(fileName in writtenHashes));
  return { installedSong, state: editedFileNames.length > 0 ? 'edited' : 'intact', editedFileNames, addedFileNames, stepsKey: getStepsKey(currentHashes) };
}

async function isFolderPresent({ songsFolder, folderPath }: { songsFolder: SongsFolder; folderPath: SongsPath }): Promise<boolean> {
  const folderName = folderPath.at(-1);
  if (folderName === undefined) return false;
  const siblings = await songsFolder.listEntries(folderPath.slice(0, -1));
  return siblings.some((entry) => entry.isFolder && getNameKey(entry.name) === getNameKey(folderName));
}
