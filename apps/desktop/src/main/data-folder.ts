import path from 'node:path';

/**
 * The data folder's name, under %APPDATA%, for copies installed while the app had its earlier product name. It holds
 * their settings, sign-in and record of installed songs, so it is a stored name and must never change: a copy that
 * started without it would be signed out and would install every song again.
 */
export const EARLIER_DATA_FOLDER_NAME = 'dancedance.studio Sync';

/**
 * The folder Sync keeps its settings, sign-in and record in, or null for Electron's default (%APPDATA%\<product name>).
 * A test run's own folder (DANCEDANCE_USER_DATA_DIR) wins; then the earlier folder, if this computer already has it.
 * It only chooses: nothing is moved, copied or deleted.
 */
export function getDataFolderOrNull({ appDataFolder, testDataFolder, isFolder }: { appDataFolder: string; testDataFolder: string | undefined; isFolder: (folder: string) => boolean }): string | null {
  if (testDataFolder) return testDataFolder;
  const earlierDataFolder = path.join(appDataFolder, EARLIER_DATA_FOLDER_NAME);
  return isFolder(earlierDataFolder) ? earlierDataFolder : null;
}
