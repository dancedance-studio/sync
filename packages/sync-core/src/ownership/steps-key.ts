import type { SongsFolder } from '../songs-folder/songs-folder';
import { buildSongsPath, getNameKey, type SongsPath } from '../songs-folder/songs-path';
import { getChartHash } from './chart-hash';

/** The files StepMania reads steps from. */
const STEPS_FILE_PATTERN = /\.(?:ssc|sma|sm|dwi)$/i;

export function isStepsFileName(fileName: string): boolean {
  return STEPS_FILE_PATTERN.test(fileName);
}

/** Each steps file's hash; null for a file Sync wrote that is gone. */
export type StepsHashesByFileName = Readonly<Record<string, string | null>>;

/** The steps files in a song folder now: the ones Sync wrote, and the ones the player put beside them. */
export async function readStepsHashes({ songsFolder, folderPath, writtenFileNames }: { songsFolder: SongsFolder; folderPath: SongsPath; writtenFileNames: readonly string[] }): Promise<StepsHashesByFileName> {
  const writtenNameKeys = new Set(writtenFileNames.map(getNameKey));
  const entries = await songsFolder.listEntries(folderPath);
  // Names that start with a dot are the system's own notes about a file (macOS writes them on USB sticks), not steps.
  const addedFileNames = entries.filter((entry) => !entry.isFolder && !entry.name.startsWith('.') && isStepsFileName(entry.name) && !writtenNameKeys.has(getNameKey(entry.name))).map((entry) => entry.name);
  const hashes = await Promise.all([...writtenFileNames, ...addedFileNames].map(async (fileName) => {
    const text = await songsFolder.readText(buildSongsPath(...folderPath, fileName));
    return [fileName, text === null ? null : getChartHash(text)] as const;
  }));
  return Object.fromEntries(hashes);
}

/** One short text for all of a folder's steps: two of them differ as soon as a steps file was edited, added or removed. */
export function getStepsKey(hashesByFileName: StepsHashesByFileName): string {
  return Object.entries(hashesByFileName).map(([fileName, hash]) => `${hash ?? 'gone'} ${getNameKey(fileName)}`).sort().join('\n');
}
