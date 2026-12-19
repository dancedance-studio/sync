/// <reference types="vite/client" />
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EARLIER_DATA_FOLDER_NAME, getDataFolderOrNull } from './data-folder';
import mainSource from './main.ts?raw';

const APP_DATA_FOLDER = path.join('C:', 'Users', 'Noa', 'AppData', 'Roaming');
const EARLIER_DATA_FOLDER = path.join(APP_DATA_FOLDER, 'dancedance.studio Sync');

function chooseWith({ testDataFolder, existingFolders }: { testDataFolder: string | undefined; existingFolders: string[] }): { chosenFolder: string | null; askedFolders: string[] } {
  const askedFolders: string[] = [];
  const isFolder = (folder: string): boolean => {
    askedFolders.push(folder);
    return existingFolders.includes(folder);
  };
  return { chosenFolder: getDataFolderOrNull({ appDataFolder: APP_DATA_FOLDER, testDataFolder, isFolder }), askedFolders };
}

describe('the data folder', () => {
  it('is the earlier folder when this computer already has it, so an updated copy keeps its sign-in and record', () => {
    expect(chooseWith({ testDataFolder: undefined, existingFolders: [EARLIER_DATA_FOLDER] })).toEqual({ chosenFolder: EARLIER_DATA_FOLDER, askedFolders: [EARLIER_DATA_FOLDER] });
  });

  it('is Electron’s default (null) on a computer without the earlier folder', () => {
    expect(chooseWith({ testDataFolder: undefined, existingFolders: [] })).toEqual({ chosenFolder: null, askedFolders: [EARLIER_DATA_FOLDER] });
  });

  it('is a test run’s own folder, even when the earlier folder exists', () => {
    expect(chooseWith({ testDataFolder: 'D:\\sync-test', existingFolders: [EARLIER_DATA_FOLDER] }).chosenFolder).toBe('D:\\sync-test');
    expect(chooseWith({ testDataFolder: '', existingFolders: [EARLIER_DATA_FOLDER] }).chosenFolder).toBe(EARLIER_DATA_FOLDER);
  });

  it('keeps the earlier folder’s exact name, which installed copies already use', () => {
    expect(EARLIER_DATA_FOLDER_NAME).toBe('dancedance.studio Sync');
  });

  // Chromium keys the single-instance lock by the data folder, and the app reads the folder once it is ready.
  it('is chosen in main.ts at the top level, before --print-version, --print-data-folder and the single-instance lock', () => {
    const setPathLines = mainSource.split('\n').filter((line) => line.includes('app.setPath(\'userData\''));
    expect(setPathLines).toHaveLength(1);
    expect(setPathLines[0]).toMatch(/^\S/);
    const choiceIndex = mainSource.indexOf('app.setPath(\'userData\'');
    for (const laterCode of ['process.argv.includes(PRINT_VERSION_ARGUMENT)', 'process.argv.includes(PRINT_DATA_FOLDER_ARGUMENT)', 'app.requestSingleInstanceLock()']) {
      expect(mainSource.indexOf(laterCode)).toBeGreaterThan(choiceIndex);
    }
  });
});
