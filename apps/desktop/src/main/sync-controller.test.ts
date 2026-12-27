import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSongFolderMarkerText, getChartHash, getStepsKey, SONG_FOLDER_MARKER_FILE_NAME, SongsFolderError, type InstalledSong, type InstalledSongsRecord, type SongsPath, type StartedWrite } from '@dancedance/sync-core';
import { buildDefaultSettings, type DesktopSettings } from './desktop-settings';
import type { DesktopSyncState } from '../shared/bridge-types';
import { JsonFileStore } from './json-file-store';
import { NodeSongsFolder } from './node-songs-folder';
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
/** What goes wrong with a request, by the end of its path ('' for every one); the rest is answered. */
let brokenPaths: Map<string, 'no-answer' | 'our-error'>;
let partyLists: unknown[] | null;
let states: DesktopSyncState[];
let supportLines: string[];
/** The versions the team hid or removed; null: a site from before that list. */
let withdrawnSongIds: { songIds: string[]; removedForGoodSongIds?: string[] } | null;

beforeEach(async () => {
  workFolder = await mkdtemp(path.join(os.tmpdir(), 'dancedance-controller-'));
  librarySongs = [LIBRARY_SONG];
  withdrawnSongIds = null;
  isGameRunning = false;
  brokenPaths = new Map();
  partyLists = null;
  states = [];
  supportLines = [];
  vi.stubGlobal('fetch', (url: string) => Promise.resolve().then(() => answerOrBreak(new URL(url).pathname)));
  const record: InstalledSongsRecord = { version: 1, installedSongs: [INSTALLED_SONG], ownedGroupNames: ['superstep'] };
  await writeSongFile({ fileName: 'Night Drive.ssc', text: LIBRARY_STEPS });
  await writeSongFile({ fileName: SONG_FOLDER_MARKER_FILE_NAME, text: buildSongFolderMarkerText(INSTALLED_SONG) });
  await writeDataFile({ fileName: 'installed-songs.json', value: record });
  await saveSettings({});
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await rm(workFolder, { recursive: true, force: true });
});

function answerOrBreak(pathname: string): Response {
  const breakage = [...brokenPaths].find(([pathEnd]) => pathname.endsWith(pathEnd))?.[1];
  if (breakage === 'no-answer') throw new TypeError('fetch failed');
  return breakage === 'our-error' ? Response.json({ error: 'Broken.' }, { status: 500 }) : answerLikeTheSite(pathname);
}

function answerLikeTheSite(pathname: string): Response {
  if (pathname === '/api/sync/library') return Response.json(librarySongs);
  if (pathname === '/api/sync/party-lists' && partyLists) return Response.json({ partyLists });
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
    services: { isGameRunning: () => Promise.resolve(isGameRunning), writeClipboard: (text: string) => { copiedText = text; return Promise.resolve(); } }, onStateChange: (state: DesktopSyncState) => { states.push(state); }, logSupportLine: (line: string) => { supportLines.push(line); },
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

describe('superstep that can’t be read', () => {
  it.each([
    ['no-answer', 'Couldn’t reach superstep', 'Maybe your internet is off. We try again by ourselves.'],
    ['our-error', 'superstep had an error', 'It’s not your internet. We try again by ourselves.'],
  ] as const)('is said once for %s, with no raw error, and never as synced or empty', async (reason, title, summaryText) => {
    brokenPaths.set('', reason);
    const controller = await startController();
    await controller.syncNow();
    await controller.syncNow();
    const state = await controller.getState();
    expect(state).toMatchObject({ libraryFault: { reason, hasSongsInGame: true, isTryingByItself: true }, hasLibraryAnswered: false, problem: null, trayStatus: reason, finishedSync: null, lastSyncAt: null, activity: [{ textBefore: title, summaryText }] });
    expect(state.activity).toHaveLength(1);
    expect(states.map((published) => published.trayStatus)).not.toContain('synced');
    expect(JSON.stringify({ ...state, dancedanceGenerator: null })).not.toMatch(/site\.test\/api|fetch failed/);
    expect(supportLines[0]).toContain(reason === 'no-answer' ? 'https://site.test/api/sync/' : 'DancedanceApiError 500: Broken.');
    expect(supportLines.join('\n')).not.toContain('device-token');
  });

  it('stays said while Sync tries again, and goes when superstep answers', async () => {
    brokenPaths.set('', 'no-answer');
    const controller = await startController();
    await controller.syncNow();
    states = [];
    await controller.syncNow();
    expect(states.filter((state) => state.syncRun).every((state) => state.libraryFault?.reason === 'no-answer' && state.trayStatus === 'syncing')).toBe(true);
    brokenPaths.clear();
    await controller.syncNow();
    expect(await controller.getState()).toMatchObject({ libraryFault: null, hasLibraryAnswered: true, trayStatus: 'synced', songs: [{ status: 'synced' }] });
    brokenPaths.set('', 'no-answer');
    await controller.syncNow();
    const { activity, songs, lastSyncAt } = await controller.getState();
    expect([activity.length, songs.length, lastSyncAt === null]).toEqual([2, 1, false]);
  });

  it('promises no trying by itself while the player paused Sync', async () => {
    await saveSettings({ isBackgroundSyncOn: false });
    brokenPaths.set('', 'our-error');
    const controller = await startController();
    await controller.syncNow();
    expect(await controller.getState()).toMatchObject({ libraryFault: { isTryingByItself: false }, trayStatus: 'paused', activity: [{ summaryText: 'It’s not your internet.' }] });
  });

  it('says "Syncing…" in the tray from the start until the first answer', async () => {
    await (await startController()).syncNow();
    const trayStatuses = states.map((state) => state.trayStatus);
    expect(trayStatuses.lastIndexOf('syncing')).toBeLessThan(trayStatuses.indexOf('synced'));
    expect(trayStatuses.slice(0, trayStatuses.indexOf('synced')).every((trayStatus) => trayStatus === 'syncing')).toBe(true);
  });

  it('doesn’t say the library is empty when StepMania held up the first sync', async () => {
    isGameRunning = true;
    const controller = await startController();
    await controller.syncNow();
    expect(await controller.getState()).toMatchObject({ hasLibraryAnswered: false, libraryFault: null, trayStatus: 'needs-attention' });
  });
});

describe('a song that couldn’t sync', () => {
  const UPDATED_SONG = { ...LIBRARY_SONG, chartVersion: 'v2' };

  it.each([['no-answer', 'No connection'], ['our-error', 'Our error']] as const)('says so for %s, keeps the old steps, and "Try again" brings it', async (reason, note) => {
    librarySongs = [UPDATED_SONG];
    brokenPaths.set('/ssc', reason);
    const controller = await startController();
    await controller.syncNow();
    await controller.syncNow();
    const state = await controller.getState();
    expect(state).toMatchObject({ songs: [{ status: 'could-not-sync', note, failure: { reason, isInGame: true } }], trayStatus: 'needs-attention', finishedSync: { failure: { reason, failedSongCount: 1, failedSongTitle: 'Night Drive', otherSongCount: null, hasSongsInGame: true } } });
    expect(state.activity).toMatchObject([{ textBefore: 'Couldn’t sync ', highlightedText: 'Night Drive', details: [{ value: 'The steps from before' }, { value: 'On your next sync' }] }]);
    expect(await readSteps()).toBe(LIBRARY_STEPS);
    await controller.copyActivityDetails();
    expect(copiedText).toContain('Couldn’t sync Night Drive — ');
    brokenPaths.clear();
    states = [];
    await controller.runSongAction({ librarySongId: SONG_ID, action: 'sync' });
    expect(states.some((published) => published.syncRun && published.songs[0]?.status === 'syncing')).toBe(true);
    expect(await controller.getState()).toMatchObject({ songs: [{ status: 'synced' }], trayStatus: 'synced', finishedSync: { failure: null } });
  });

  it.each([
    ['the game, which started in the middle of the sync', true, 'Game is open', 'StepMania is open. Close it, then try again.'],
    ['another program', false, 'File is in use', 'Another program is using this song. Close it, then try again.'],
  ])('says that its file is in use by %s', async (_name, doesGameStart, note, summaryText) => {
    librarySongs = [UPDATED_SONG];
    vi.spyOn(NodeSongsFolder.prototype, 'writeText').mockImplementation(() => {
      isGameRunning = doesGameStart;
      return Promise.reject(new SongsFolderError({ failure: 'locked', message: 'EBUSY' }));
    });
    const controller = await startController();
    await controller.syncNow();
    expect(await controller.getState()).toMatchObject({ songs: [{ status: 'could-not-sync', note }], activity: [{ highlightedText: 'Night Drive', summaryText }], trayStatus: 'needs-attention' });
    await controller.copyActivityDetails();
    expect(copiedText).toContain(`${summaryText} (locked)`);
    expect(supportLines.join('\n')).toContain('SongWriteError locked: ');
  });

  it('opens an Activity an older Sync saved, and settings without the new places', async () => {
    const oldSettings = Object.fromEntries(Object.entries(buildDefaultSettings()).filter(([name]) => name !== 'pressedPartyStepsKeysByListId'));
    await writeDataFile({ fileName: 'settings.json', value: { ...oldSettings, game: { gameName: 'StepMania 5', songsFolderPath: path.join(workFolder, 'Songs') }, activity: [{ librarySongId: SONG_ID, kind: 'failed', at: '2026-12-24T10:00:00Z', folderPath: SONG_FOLDER, failure: 'download-failed', message: 'An old sentence.' }] } });
    const controller = await startController();
    await controller.syncNow();
    expect((await controller.getState()).activity.at(-1)).toMatchObject({ textBefore: 'Couldn’t save ', highlightedText: 'Night Drive', summaryText: 'An old sentence.' });
  });
});

describe('a sync that stops with a problem', () => {
  it.each([
    ['a known drive', 'C:', 'Your disk is full. Free up space on C:, then try again.'],
    ['no known drive', null, 'Your disk is full. Free up some space, then try again.'],
  ])('says that the disk is full when Sync can’t save its own files, with %s, and shows no result of an earlier sync', async (_name, driveName, problem) => {
    const controller = await startController();
    await controller.syncNow();
    expect(await controller.getState()).toMatchObject({ problem: null, finishedSync: { needsYouCount: 0 } });
    vi.spyOn(JsonFileStore.prototype, 'save').mockRejectedValue(new SongsFolderError({ failure: 'disk-full', message: 'ENOSPC: no space left on device, write', driveName }));
    await controller.syncNow();
    expect(await controller.getState()).toMatchObject({ problem, finishedSync: null });
    expect(supportLines.join('\n')).toContain('ENOSPC');
    vi.restoreAllMocks();
    await controller.syncNow();
    expect(await controller.getState()).toMatchObject({ problem: null, finishedSync: { needsYouCount: 0 } });
  });

  it.each([['no-answer'], ['our-error']] as const)('shows no result of an earlier sync after %s either', async (reason) => {
    const controller = await startController();
    await controller.syncNow();
    brokenPaths.set('', reason);
    await controller.syncNow();
    expect(await controller.getState()).toMatchObject({ libraryFault: { reason }, finishedSync: null });
  });
});

describe('superstep that can’t be read while the disk is full', () => {
  it('stays said, the disk goes to the support log, and the next sync runs', async () => {
    const controller = await startController();
    brokenPaths.set('', 'no-answer');
    vi.spyOn(JsonFileStore.prototype, 'save').mockRejectedValue(new SongsFolderError({ failure: 'disk-full', message: 'ENOSPC: no space left on device, write', driveName: 'C:' }));
    await expect(controller.syncNow()).resolves.toBeUndefined();
    expect(await controller.getState()).toMatchObject({ libraryFault: { reason: 'no-answer' }, problem: null, syncRun: null });
    expect(supportLines.join('\n')).toContain('ENOSPC');
    vi.restoreAllMocks();
    brokenPaths.clear();
    await controller.syncNow();
    expect(await controller.getState()).toMatchObject({ libraryFault: null, songs: [{ status: 'synced' }] });
  });
});

describe('“Use library version” on one party list’s copy', () => {
  const MY_STEPS = 'the player’s own steps';
  const getPartyStepsPath = (groupName: string): string => path.join(workFolder, 'Songs', groupName, 'Night Drive', 'Night Drive.ssc');
  const buildList = (name: string) => ({ id: `party_${name.toLowerCase()}`, slug: name.toLowerCase(), name, gameFolderName: `Party - ${name}`, endsAt: null, songs: [LIBRARY_SONG] });
  const FRIDAY_PRESS = { partyListId: 'party_friday', librarySongId: SONG_ID, action: 'replace-with-dancedance' } as const;

  /** Night Drive in the normal folder and in two party lists, each copy with the player's own steps. */
  async function startWithEditedCopies(): Promise<SyncController> {
    partyLists = [buildList('Friday'), buildList('Saturday')];
    const partyFolders = ['Friday', 'Saturday'].map((name) => ({ partyListId: `party_${name.toLowerCase()}`, baseName: `Party - ${name}`, groupName: `Party - ${name}`, installedSongs: [{ ...INSTALLED_SONG, installId: `install-${name}`, folderPath: [`Party - ${name}`, 'Night Drive'] }] }));
    for (const { groupName, installedSongs: [copy] } of partyFolders) {
      await mkdir(path.dirname(getPartyStepsPath(groupName)), { recursive: true });
      await writeFile(getPartyStepsPath(groupName), MY_STEPS, 'utf8');
      await writeFile(path.join(path.dirname(getPartyStepsPath(groupName)), SONG_FOLDER_MARKER_FILE_NAME), buildSongFolderMarkerText(copy ?? INSTALLED_SONG), 'utf8');
    }
    await writeSongFile({ fileName: 'Night Drive.ssc', text: MY_STEPS });
    await writeDataFile({ fileName: 'installed-songs.json', value: { version: 1, installedSongs: [INSTALLED_SONG], ownedGroupNames: ['superstep', 'Party - Friday', 'Party - Saturday'], partyFolders } });
    const controller = await startController();
    await controller.syncNow();
    return controller;
  }

  const readAllSteps = () => Promise.all([readSteps(), readFile(getPartyStepsPath('Party - Friday'), 'utf8'), readFile(getPartyStepsPath('Party - Saturday'), 'utf8')]);

  it('replaces that copy only, once, and is then forgotten', async () => {
    const controller = await startWithEditedCopies();
    expect((await controller.getState()).partyFolders.map((partyFolder) => partyFolder.songsWithOwnSteps)).toEqual([[{ librarySongId: SONG_ID, title: 'Night Drive' }], [{ librarySongId: SONG_ID, title: 'Night Drive' }]]);
    await controller.runPartyCopyAction(FRIDAY_PRESS);
    expect(await readAllSteps()).toEqual([MY_STEPS, expect.stringContaining('#TITLE:Night Drive;'), MY_STEPS]);
    expect((await readSettings()).pressedPartyStepsKeysByListId).toEqual({});
  });

  it('pressed while StepMania runs never replaces steps saved after it, also not after a restart', async () => {
    const controller = await startWithEditedCopies();
    isGameRunning = true;
    await controller.runPartyCopyAction(FRIDAY_PRESS);
    await writeFile(getPartyStepsPath('Party - Friday'), 'newer own steps', 'utf8');
    isGameRunning = false;
    const restarted = await startController();
    await restarted.syncNow();
    expect(await readAllSteps()).toEqual([MY_STEPS, 'newer own steps', MY_STEPS]);
    expect((await readSettings()).pressedPartyStepsKeysByListId).toEqual({});
  });

  it('can be taken back with "Keep mine" while it waits', async () => {
    const controller = await startWithEditedCopies();
    isGameRunning = true;
    await controller.runPartyCopyAction(FRIDAY_PRESS);
    await controller.runPartyCopyAction({ ...FRIDAY_PRESS, action: 'keep-mine' });
    isGameRunning = false;
    await controller.syncNow();
    expect(await readAllSteps()).toEqual([MY_STEPS, MY_STEPS, MY_STEPS]);
  });

  it('changes nothing for the copy in the normal folder’s own press either way', async () => {
    const controller = await startWithEditedCopies();
    await controller.runSongAction({ librarySongId: SONG_ID, action: 'replace-with-dancedance' });
    expect(await readAllSteps()).toEqual([expect.stringContaining('#TITLE:Night Drive;'), MY_STEPS, MY_STEPS]);
  });
});
