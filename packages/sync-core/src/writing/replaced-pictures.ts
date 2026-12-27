import { isStepsFileName } from '../ownership/steps-key';
import { SongsFolderError, type SongsFolder } from '../songs-folder/songs-folder';
import { buildSongsPath, getNameKey, type SongsPath } from '../songs-folder/songs-path';

/** A new song file or picture, beside the old one until it takes its place. */
export const NEW_FILE_SUFFIX = '.dancedance-new';
/** An old picture, kept beside the new one until that one is in its place. */
const REPLACED_FILE_SUFFIX = '.dancedance-old';

/**
 * New pictures for a song that is in the game. Each is written beside the old one and then swapped, so neither a full
 * disk nor a sync that is cut off leaves a part of a picture under its real name.
 */
export async function replacePictures({ songsFolder, folder, pictures }: { songsFolder: SongsFolder; folder: SongsPath; pictures: readonly { fileName: string; bytes: Uint8Array }[] }): Promise<void> {
  await finishReplacingPictures({ songsFolder, folder });
  for (const { fileName, bytes } of pictures) {
    const path = [...folder, ...buildSongsPath(fileName)];
    // An update brings all pictures again, and most of the time none of them changed.
    if (await songsFolder.hasSameBytes?.({ path, bytes })) continue;
    await replacePicture({ songsFolder, path, bytes });
  }
}

/**
 * Clears up after a sync that was cut off in the middle: an old picture without a new one in its place goes back, and
 * Sync's own files beside them go. New steps without the old ones stay: they are the only steps the song has. Only for
 * a song folder of Sync's own that no other sync is writing.
 */
export async function finishReplacingPictures({ songsFolder, folder }: { songsFolder: SongsFolder; folder: SongsPath }): Promise<void> {
  const fileNames = (await songsFolder.listEntries(folder)).filter((entry) => !entry.isFolder).map((entry) => entry.name);
  const nameKeys = new Set(fileNames.map(getNameKey));
  for (const replacedName of fileNames.filter((fileName) => fileName.endsWith(REPLACED_FILE_SUFFIX))) {
    const pictureName = replacedName.slice(0, -REPLACED_FILE_SUFFIX.length);
    const replacedPath = [...folder, replacedName];
    if (nameKeys.has(getNameKey(pictureName))) await songsFolder.removeFile(replacedPath);
    else await songsFolder.rename({ from: replacedPath, to: [...folder, pictureName] });
  }
  for (const newName of fileNames.filter((fileName) => fileName.endsWith(NEW_FILE_SUFFIX))) {
    const fileName = newName.slice(0, -NEW_FILE_SUFFIX.length);
    if (nameKeys.has(getNameKey(fileName)) || !isStepsFileName(fileName)) await songsFolder.removeFile([...folder, newName]);
  }
}

async function replacePicture({ songsFolder, path, bytes }: { songsFolder: SongsFolder; path: SongsPath; bytes: Uint8Array }): Promise<void> {
  const newPath = withSuffix({ path, suffix: NEW_FILE_SUFFIX });
  const replacedPath = withSuffix({ path, suffix: REPLACED_FILE_SUFFIX });
  try {
    await songsFolder.writeBytes({ path: newPath, bytes });
    await moveAside({ songsFolder, path, replacedPath });
  } catch (error) {
    await removeFilesQuietly({ songsFolder, paths: [newPath, replacedPath] });
    throw error;
  }
  try {
    await songsFolder.rename({ from: newPath, to: path });
  } catch (error) {
    // The website renames a file by copying it, so a part of the new picture can be there, and the space is needed too.
    await removeFilesQuietly({ songsFolder, paths: [newPath, path] });
    await songsFolder.rename({ from: replacedPath, to: path }).catch(() => undefined);
    throw error;
  }
  await songsFolder.removeFile(replacedPath);
}

/** A picture the song didn't have before has nothing to move. */
async function moveAside({ songsFolder, path, replacedPath }: { songsFolder: SongsFolder; path: SongsPath; replacedPath: SongsPath }): Promise<void> {
  try {
    await songsFolder.rename({ from: path, to: replacedPath });
  } catch (error) {
    if (!(error instanceof SongsFolderError && error.failure === 'not-found')) throw error;
  }
}

/** Why the picture couldn't be replaced matters more; what is left goes at the next update. */
async function removeFilesQuietly({ songsFolder, paths }: { songsFolder: SongsFolder; paths: readonly SongsPath[] }): Promise<void> {
  for (const path of paths) await songsFolder.removeFile(path).catch(() => undefined);
}

export function withSuffix({ path, suffix }: { path: SongsPath; suffix: string }): SongsPath {
  return [...path.slice(0, -1), `${path.at(-1) ?? ''}${suffix}`];
}
