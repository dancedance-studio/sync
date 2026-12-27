import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSongFolderMarkerText, getChartHash, getStepsKey, SONG_FOLDER_MARKER_FILE_NAME, type InstalledSong, type InstalledSongsRecord, type SongsPath, type StartedWrite } from '@dancedance/sync-core';
import { buildDefaultSettings, type DesktopSettings } from './desktop-settings';
import { SyncController, type SyncControllerOptions } from './sync-controller';

vi.mock('electron', () => ({}));
// Neither this computer's own games nor its local bridge ports belong in a test, and no job is taken from the website.
vi.mock('./game-detection', () => ({ getInstallParentFolders: () => [], findInstalledGames: () => Promise.resolve([]) }));
vi.mock('./local-bridge-server', () => ({ LocalBridgeServer: class { readonly port = null; readonly start = () => Promise.resolve(); } }));
vi.mock('./site-link-jobs', () => ({ SiteLinkJobs: class { readonly start = () => undefined; readonly handleAddonsChange = () => undefined; } }));

const SONG_ID = 'song_night';
const LIBRARY_SONG = { librarySongId: SONG_ID, slug: 'night-drive', title: 'Night Drive', artist: 'Lumen Park', chartVersion: 'v1', imageKinds: [], hasFingerprint: true };
const LIBRARY_STEPS = '#TITLE:Night Drive;\n#MUSIC:music.ogg;\n#OFFSET:0.000000;\n';
const SONG_FOLDER = ['superstep', 'Night Drive'];
const INSTALLED_SONG: InstalledSong = { librarySongId: SONG_ID, chartVersion: 'v1', installId: 'install-1', folderPath: SONG_FOLDER, chartHashesByFileName: { 'Night Drive.ssc': getChartHash(LIBRARY_STEPS) }, music: { fileName: 'music.ogg', shiftSeconds: 0 }, installedAt: '2026-12-24T10:00:00Z' };

let workFolder: string;
let copiedText = '';
let librarySongs: unknown[];
let isGameRunning: boolean;
/** The versions the team hid or removed; null: a site from before that list. */
let withdrawnSongIds: { songIds: string[]; removedForGoodSongIds?: string[] } | null;

beforeEach(async () => {
  workFolder = await mkdtemp(path.join(os.tmpdir(), 'dancedance-controller-'));
  librarySongs = [LIBRARY_SONG];
  withdrawnSongIds = null;
  isGameRunning = false;
  vi.stubGlobal('fetch', (url: string) => Promise.resolve(answerLikeTheSite(new URL(url).pathname)));
  const record: InstalledSongsRecord = { version: 1, installedSongs: [INSTALLED_SONG], ownedGroupNames: ['superstep'] };
  await writeSongFile({ fileName: 'Night Drive.ssc', text: LIBRARY_STEPS });
  await writeSongFile({ fileName: SONG_FOLDER_MARKER_FILE_NAME, text: buildSongFolderMarkerText(INSTALLED_SONG) });
  await writeDataFile({ fileName: 'installed-songs.json', value: record });
  await saveSettings({});
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await rm(workFolder, { recursive: true, force: true });
});

function answerLikeTheSite(pathname: string): Response {
  if (pathname === '/api/sync/library') return Response.json(librarySongs);
  if (pathname === '/api/sync/library/removed' && withdrawnSongIds) return Response.json(withdrawnSongIds);
  if (pathname === `/api/sync/songs/${SONG_ID}/ssc`) return new Response(LIBRARY_STEPS);
  return Response.json({ error: 'Not found.' }, { status: 404 });
}

function getSongFilePath(fileName: string): string {
  return path.join(workFolder, 'Songs', ...(SONG_FOLDER as SongsPath), fileName);
}

async function writeSongFile({ fileName, text }: { fileName: string; text: string }): Promise<void> {
  await mkdir(path.dirname(getSongFilePath(fileName)), { recursive: true });
  await writeFile(getSongFilePath(fileName), text, 'utf8');
}

async function writeDataFile({ fileName, value }: { fileName: string; value: unknown }): Promise<void> {
  await mkdir(path.join(workFolder, 'data'), { recursive: true });
  await writeFile(path.join(workFolder, 'data', fileName), JSON.stringify(value), 'utf8');
}

async function saveSettings(changes: Record<string, unknown>): Promise<void> {
  await writeDataFile({ fileName: 'settings.json', value: { ...buildDefaultSettings(), game: { gameName: 'StepMania 5', songsFolderPath: path.join(workFolder, 'Songs') }, ...changes } });
}

async function readSettings(): Promise<DesktopSettings> {
  return JSON.parse(await readFile(path.join(workFolder, 'data', 'settings.json'), 'utf8')) as DesktopSettings;
}

function readSteps(): Promise<string> {
  return readFile(getSongFilePath('Night Drive.ssc'), 'utf8');
}

/** The app started fresh on the saved settings and record, signed in to a pretend site. */
async function startController(): Promise<SyncController> {
  const options = {
    dataFolder: path.join(workFolder, 'data'), appDataFolder: workFolder, siteUrl: 'https://site.test', appVersion: '0.0.0', computerName: 'PC', systemName: 'Windows 11',
    tokenStore: { load: () => Promise.resolve('device-token') }, pairedBrowserStore: { load: () => Promise.resolve([]), save: () => Promise.resolve() }, bridgeOrigins: [], audioBridge: {}, appUpdater: null,
    startWithWindows: { command: null, apply: () => undefined }, readInstallerChoices: () => Promise.resolve(null),
    services: { isGameRunning: () => Promise.resolve(isGameRunning), writeClipboard: (text: string) => { copiedText = text; return Promise.resolve(); } }, onStateChange: () => undefined, logSupportLine: () => undefined,
  };
  const controller = new SyncController(options as unknown as SyncControllerOptions);
  await controller.initialize();
  return controller;
}

describe('“Use library version”', () => {
  it('replaces the edit once and is forgotten, so the next edit stays', async () => {
    await writeSongFile({ fileName: 'Night Drive.ssc', text: 'the player’s first edit' });
    const controller = await startController();
    await controller.syncNow();
    expect((await controller.getState()).songs[0]?.status).toBe('you-edited-this');
    await controller.runSongAction({ librarySongId: SONG_ID, action: 'replace-with-dancedance' });
    expect(await readSteps()).toContain('#TITLE:Night Drive;');
    expect((await controller.getState()).songs[0]?.status).toBe('synced');
    expect((await readSettings()).replaceEditedSongIds).toEqual([]);

    await writeSongFile({ fileName: 'Night Drive.ssc', text: 'the player’s second edit' });
    await controller.syncNow();
    expect(await readSteps()).toBe('the player’s second edit');
    expect((await controller.getState()).songs[0]?.status).toBe('you-edited-this');
  });

  it('that an earlier version saved never overwrites an edit after the update; the row asks again', async () => {
    await saveSettings({ version: 1, replaceEditedSongIds: [SONG_ID] });
    await writeSongFile({ fileName: 'Night Drive.ssc', text: 'the player’s own steps' });
    const controller = await startController();
    await controller.syncNow();
    expect(await readSteps()).toBe('the player’s own steps');
    expect((await controller.getState()).songs[0]?.status).toBe('you-edited-this');
  });

  it('that this version saved is still there after a second start', async () => {
    await saveSettings({ replaceEditedSongIds: [SONG_ID], pressedStepsKeysBySongId: { [SONG_ID]: getStepsKey({ 'Night Drive.ssc': getChartHash('the player’s own steps') }) } });
    await writeSongFile({ fileName: 'Night Drive.ssc', text: 'the player’s own steps' });
    await (await startController()).syncNow();
    expect(await readSteps()).toContain('#TITLE:Night Drive;');
  });

  it('pressed while StepMania runs is about the steps of then: an edit made before the next sync stays', async () => {
    await writeSongFile({ fileName: 'Night Drive.ssc', text: 'the edit the press is about' });
    const controller = await startController();
    isGameRunning = true;
    await controller.runSongAction({ librarySongId: SONG_ID, action: 'replace-with-dancedance' });
    await writeSongFile({ fileName: 'Night Drive.ssc', text: 'the player’s newer edit' });
    isGameRunning = false;
    await controller.syncNow();
    expect(await readSteps()).toBe('the player’s newer edit');
    expect((await controller.getState()).songs[0]?.status).toBe('you-edited-this');
    expect(await readSettings()).toMatchObject({ replaceEditedSongIds: [], pressedStepsKeysBySongId: {} });
  });
});

describe('“Remove from my game” for a song that is in the library', () => {
  it('is not remembered: the copy stays when the song leaves the library later', async () => {
    await writeSongFile({ fileName: 'Night Drive.ssc', text: 'the player’s own steps' });
    const controller = await startController();
    await controller.runSongAction({ librarySongId: SONG_ID, action: 'remove-from-game' });
    librarySongs = [];
    await controller.syncNow();
    expect(await readSteps()).toBe('the player’s own steps');
  });
});

describe('a song that left the library', () => {
  it('has a row, and only the player’s "Remove from game" deletes its copy', async () => {
    librarySongs = [];
    const controller = await startController();
    await controller.syncNow();
    expect(await controller.getState()).toMatchObject({ trayStatus: 'needs-attention', finishedSync: { needsYouCount: 1 }, songs: [{ title: 'Night Drive', status: 'removed-from-library' }] });
    expect(await readSteps()).toBe(LIBRARY_STEPS);
    await controller.runSongAction({ librarySongId: SONG_ID, action: 'remove-from-game' });
    await expect(readSteps()).rejects.toThrow('ENOENT');
    expect(await controller.getState()).toMatchObject({ trayStatus: 'synced', songs: [] });
  });

  it('needs the player no more after "Keep", also after a restart', async () => {
    librarySongs = [];
    await (await startController()).runSongAction({ librarySongId: SONG_ID, action: 'keep-in-game' });
    const restarted = await startController();
    await restarted.syncNow();
    expect(await restarted.getState()).toMatchObject({ trayStatus: 'synced', finishedSync: { needsYouCount: 0 }, songs: [{ status: 'removed-from-library', statusActions: [] }] });
    expect(await readSteps()).toBe(LIBRARY_STEPS);
  });

  it('is a normal song when it comes back, and Sync asks again when it leaves once more', async () => {
    librarySongs = [];
    const controller = await startController();
    await controller.runSongAction({ librarySongId: SONG_ID, action: 'keep-in-game' });
    librarySongs = [LIBRARY_SONG];
    await controller.syncNow();
    expect((await controller.getState()).songs).toMatchObject([{ title: 'Night Drive', artist: 'Lumen Park', status: 'synced' }]);
    librarySongs = [];
    await controller.syncNow();
    expect((await controller.getState()).trayStatus).toBe('needs-attention');
  });

  it('is told apart by its id from another version with the same title: only the chosen one is removed', async () => {
    const otherSong: InstalledSong = { ...INSTALLED_SONG, librarySongId: 'song_night_other', installId: 'install-2', folderPath: ['Electronic', 'Night Drive'] };
    const otherFolder = path.join(workFolder, 'Songs', 'Electronic', 'Night Drive');
    await mkdir(otherFolder, { recursive: true });
    await writeFile(path.join(otherFolder, 'Night Drive.ssc'), LIBRARY_STEPS, 'utf8');
    await writeFile(path.join(otherFolder, SONG_FOLDER_MARKER_FILE_NAME), buildSongFolderMarkerText(otherSong), 'utf8');
    await writeDataFile({ fileName: 'installed-songs.json', value: { version: 1, installedSongs: [INSTALLED_SONG, otherSong], ownedGroupNames: ['superstep', 'Electronic'] } });
    librarySongs = [];
    const controller = await startController();
    await controller.syncNow();
    const { songs, songDetailsById } = await controller.getState();
    expect(songs.map((song) => song.title)).toEqual(['Night Drive', 'Night Drive']);
    const chosenSong = songs.find((song) => songDetailsById[song.librarySongId]?.gameFolderPath === 'Songs/Electronic/Night Drive');

    await controller.runSongAction({ librarySongId: chosenSong?.librarySongId ?? '', action: 'remove-from-game' });
    await expect(readFile(path.join(otherFolder, 'Night Drive.ssc'), 'utf8')).rejects.toThrow('ENOENT');
    expect(await readSteps()).toBe(LIBRARY_STEPS);
    expect((await controller.getState()).songs).toMatchObject([{ librarySongId: SONG_ID, status: 'removed-from-library' }]);
  });

  it('can still be removed after "Keep"', async () => {
    librarySongs = [];
    const controller = await startController();
    await controller.runSongAction({ librarySongId: SONG_ID, action: 'keep-in-game' });
    await controller.runSongAction({ librarySongId: SONG_ID, action: 'remove-from-game' });
    await expect(readSteps()).rejects.toThrow('ENOENT');
  });
});

describe('a sync that was cut off', () => {
  it('leaves no hidden folder behind after the next one, and folders without a note stay', async () => {
    const startedWrite: StartedWrite = { installId: 'install-2', groupName: 'superstep', installedSong: null, partyFolder: null };
    await writeDataFile({ fileName: 'installed-songs.json', value: { version: 1, installedSongs: [INSTALLED_SONG], ownedGroupNames: ['superstep'], startedWrites: [startedWrite] } });
    const groupFolder = path.join(workFolder, 'Songs', 'superstep');
    for (const folderName of ['.dancedance-new-install-2', '.dancedance-new-unknown']) await mkdir(path.join(groupFolder, folderName, 'inside'), { recursive: true });
    await (await startController()).syncNow();
    expect((await readdir(groupFolder)).sort()).toEqual(['.dancedance-new-unknown', 'Night Drive']);
    expect(await readFile(path.join(workFolder, 'data', 'installed-songs.json'), 'utf8')).not.toContain('startedWrites');
  });
});

describe('a player’s version of a song', () => {
  const PLAYERS_SONG = { ...LIBRARY_SONG, chartVersion: 'v2', songPageId: 'page_night', playerVersion: { maker: { kind: 'named', name: '@mika_steps' }, label: 'calm', numberOnPage: null, ladderStatus: 'pending' } };

  it('names its maker in the row, in Activity and in the support log', async () => {
    librarySongs = [PLAYERS_SONG];
    const controller = await startController();
    await controller.syncNow();
    const { songs, activity } = await controller.getState();
    expect(songs[0]?.version).toEqual({ makerName: '@mika_steps', isMakerNamed: true, labelText: 'calm', ladderStatus: 'pending' });
    expect(activity[0]).toMatchObject({ textBefore: 'Updated ', highlightedText: 'Night Drive', version: { makerName: '@mika_steps', labelText: 'calm' }, textAfter: '' });
    await controller.copyActivityDetails();
    expect(copiedText).toMatch(/Z Updated Night Drive by @mika_steps · calm — superstep\/Night Drive$/);
  });

  it('keeps its title, artist and maker when it leaves the library, also after a restart', async () => {
    librarySongs = [PLAYERS_SONG];
    await (await startController()).syncNow();
    librarySongs = [];
    const restarted = await startController();
    await restarted.syncNow();
    expect((await restarted.getState()).songs).toMatchObject([{ title: 'Night Drive', artist: 'Lumen Park', status: 'removed-from-library', version: { makerName: '@mika_steps', labelText: 'calm', ladderStatus: null } }]);
  });

  it('leaves no name and no label in the window, the record or the settings once the team removed it', async () => {
    librarySongs = [PLAYERS_SONG];
    const controller = await startController();
    await controller.syncNow();
    librarySongs = [];
    withdrawnSongIds = { songIds: [SONG_ID], removedForGoodSongIds: [SONG_ID] };
    await controller.syncNow();
    const state = await controller.getState();
    expect(state.songs).toMatchObject([{ title: 'Night Drive', version: { makerName: 'another player', labelText: null, ladderStatus: null } }]);
    expect(state.activity[0]).toMatchObject({ highlightedText: 'Night Drive', version: { makerName: 'another player', labelText: null } });
    const savedFiles = await Promise.all((await readdir(path.join(workFolder, 'data'))).map((fileName) => readFile(path.join(workFolder, 'data', fileName), 'utf8')));
    expect(`${JSON.stringify(state)}${savedFiles.join('')}`).not.toMatch(/mika_steps|calm/);
  });

  it('forgets the name of a hidden version in the row, keeps its Activity lines, and gets everything back', async () => {
    librarySongs = [PLAYERS_SONG];
    const controller = await startController();
    await controller.syncNow();
    librarySongs = [];
    withdrawnSongIds = { songIds: [SONG_ID], removedForGoodSongIds: [] };
    await controller.syncNow();
    const hidden = await controller.getState();
    expect(hidden.songs).toMatchObject([{ version: { makerName: 'another player', labelText: null }, removal: { withdrawal: 'hidden' } }]);
    expect(hidden.activity[0]).toMatchObject({ version: { makerName: '@mika_steps', labelText: 'calm' } });
    librarySongs = [PLAYERS_SONG];
    withdrawnSongIds = { songIds: [], removedForGoodSongIds: [] };
    await controller.syncNow();
    expect((await controller.getState()).songs).toMatchObject([{ status: 'synced', version: { makerName: '@mika_steps', labelText: 'calm', ladderStatus: 'pending' }, removal: { withdrawal: null } }]);
  });

  it('copies lines from before versions to the support log as they always were', async () => {
    await saveSettings({ activity: [{ librarySongId: SONG_ID, kind: 'added', at: '2026-12-24T10:00:00Z', folderPath: SONG_FOLDER }] });
    await (await startController()).copyActivityDetails();
    expect(copiedText).toContain('\n2026-12-24T10:00:00Z added superstep/Night Drive');
  });
});
