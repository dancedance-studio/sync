import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { buildEmptyInstalledSongsRecord, buildSongsPath, withInstalledSong, type ActivityEvent, type ActivityLogEvent, type InstalledSongsRecord, type LibrarySongDetails, type PartyFolderPlan, type SongFailure, type SongPlan, type SyncPartyList } from '@dancedance/sync-core';
import { JudgmentFlash, type FinishedSyncFailureView } from '../progress/judgment-flash';
import { SongList } from '../songs/song-list';
import { buildPartyFolderViews } from './build-party-folder-views';
import { buildActivityEntries, buildFinishedSyncView, buildSongDetailsById, buildSongRows, getActivityEntryText, getTrayStatus, type SongViewInput } from './build-sync-views';

const NIGHT_DRIVE: LibrarySongDetails = { librarySongId: 'night', slug: 'night-drive', title: 'Night Drive', artist: 'Lumen Park', album: null, genre: 'House', lengthSeconds: 221, levels: [1, 3, 5, 7, null], bpm: 118, videoId: null, chartVersion: 'v2', imageKinds: [], hasFingerprint: true };
const LOW_TIDE: LibrarySongDetails = { ...NIGHT_DRIVE, librarySongId: 'low', slug: 'low-tide', title: 'Low Tide' };
const SITE_ADDRESS_TEXT = 'https://superstep.example/api answered with an error (500).';
const MIKA = { title: 'Night Drive', makerName: '@mika_steps', labelText: 'calm' };

function buildPlan({ librarySongId, status, actions = [] }: Pick<SongPlan, 'librarySongId' | 'status'> & Partial<SongPlan>): SongPlan {
  return { librarySongId, status, actions, isWaitingForAddon: false };
}

function buildRecord(librarySongIds: string[]): InstalledSongsRecord {
  return librarySongIds.reduce((record, librarySongId) => withInstalledSong({ record, installedSong: { librarySongId, chartVersion: 'v1', installId: librarySongId, folderPath: buildSongsPath('superstep', librarySongId), chartHashesByFileName: {}, music: { fileName: 'music.ogg', shiftSeconds: 0 }, installedAt: '2026-12-24T10:00:00Z' } }), buildEmptyInstalledSongsRecord());
}

/** Night Drive is in the game and has an update; Low Tide is new, and superstep gave an error for its sound. */
function buildInput(overrides: Partial<SongViewInput> = {}): SongViewInput {
  return {
    librarySongs: [NIGHT_DRIVE, LOW_TIDE],
    songPlans: [buildPlan({ librarySongId: 'night', status: 'syncing' }), buildPlan({ librarySongId: 'low', status: 'needs-audio' })],
    audioResultsBySongId: new Map([['low', { match: { kind: 'not-found', isWaitingForAddon: false }, addonMessages: [SITE_ADDRESS_TEXT], pageLinks: [] }]]),
    record: buildRecord(['night']),
    pickedSongIds: new Set(),
    addonNamesBySourceId: new Map(),
    songFailures: [{ librarySongId: 'night', partyListId: null, reason: 'no-answer' }, { librarySongId: 'low', partyListId: null, reason: 'our-error' }],
    ...overrides,
  };
}

describe('the row of a song that couldn’t sync', () => {
  it('says so with whose fault it was, and never what the server wrote', () => {
    const rows = buildSongRows(buildInput());
    expect(rows.map((row) => [row.status, row.note, row.failure?.isInGame])).toEqual([['could-not-sync', 'No connection', true], ['could-not-sync', 'Our error', false]]);
    expect(JSON.stringify([rows, buildSongDetailsById(buildInput())])).not.toContain('https:');
  });

  it('says "Syncing…" only while a sync runs', () => {
    expect(buildSongRows(buildInput({ isSyncing: true })).map((row) => [row.status, row.note])).toEqual([['syncing', null], ['syncing', null]]);
  });

  it.each([['disk-full', 'Disk is full'], ['file-in-use', 'File is in use'], ['game-open', 'Game is open'], ['other', null]] as const)('says %s of the computer itself in a few words, or nothing: %s', (reason, note) => {
    const [row] = buildSongRows(buildInput({ songFailures: [{ librarySongId: 'night', partyListId: null, reason }] }));
    expect([row?.status, row?.note]).toEqual(['could-not-sync', note]);
  });

  it('isn’t the row’s own failure when only a party list’s copy failed', () => {
    const input = buildInput({ songPlans: [buildPlan({ librarySongId: 'night', status: 'synced' })], librarySongs: [NIGHT_DRIVE], songFailures: [{ librarySongId: 'night', partyListId: 'party', reason: 'no-answer' }] });
    expect(buildSongRows(input)[0]?.status).toBe('synced');
  });

  it('offers "Try again" beside the reason, and a red number second over the list', () => {
    const onSongAction = vi.fn();
    render(<SongList rows={buildSongRows(buildInput({ shouldNameMakers: true }))} isSyncing={false} selectedSongId={null} onOpenSongDetails={vi.fn()} onSongAction={onSongAction} />);
    const button = screen.getByRole('button', { name: /^Try again, Night Drive/ });
    expect(button.parentElement?.textContent).toBe('No connectionTry again');
    fireEvent.click(button);
    expect(onSongAction).toHaveBeenCalledWith({ librarySongId: 'night', action: 'sync' });
    const counters = [...screen.getByRole('group', { name: 'Filter by status' }).children];
    expect(counters.slice(0, 3).map((counter) => counter.textContent)).toEqual(['0Synced', '2Couldn’t sync', '0Needs audio']);
  });

  it('has no number over the list when every song could sync', () => {
    render(<SongList rows={buildSongRows(buildInput({ songPlans: [buildPlan({ librarySongId: 'night', status: 'synced' })], songFailures: [] }))} isSyncing={false} selectedSongId={null} onOpenSongDetails={vi.fn()} onSongAction={vi.fn()} />);
    expect(screen.queryByText('Couldn’t sync')).toBeNull();
  });
});

describe('the Activity after a sync that went wrong', () => {
  const buildEntries = (events: ActivityLogEvent[]) => buildActivityEntries({ events, librarySongs: [], shouldNameMakers: true });
  const AT = '2026-12-26T18:42:00Z';

  it('names the one song, whose fault it was and what the game has', () => {
    const [entry] = buildEntries([{ kind: 'songs-not-synced', at: AT, reason: 'our-error', songs: [{ librarySongId: 'night', folderPath: [], isInGame: true, song: MIKA }] }]);
    if (!entry) throw new Error('There is no entry.');
    expect(getActivityEntryText(entry)).toBe('Couldn’t sync Night Drive by @mika_steps · calm');
    expect(entry).toMatchObject({ kind: 'could-not-sync', summaryText: 'superstep had an error. It’s not your internet.', details: [{ label: 'In your game', value: 'The steps from before' }, { label: 'Next try', value: 'On your next sync' }] });
  });

  it('says "Not yet" for a new song', () => {
    const [entry] = buildEntries([{ kind: 'songs-not-synced', at: AT, reason: 'no-answer', songs: [{ librarySongId: 'low', folderPath: ['superstep', 'Low Tide'], isInGame: false }] }]);
    expect(entry).toMatchObject({ highlightedText: 'Low Tide', summaryText: 'Couldn’t reach superstep. Maybe your internet is off.', details: [{ label: 'In your game', value: 'Not yet' }, { label: 'Next try' }] });
  });

  it('counts ten songs in one line, with the names inside', () => {
    const songs = Array.from({ length: 10 }, (_unused, index) => ({ librarySongId: `song_${String(index)}`, folderPath: ['superstep', `Song ${String(index)}`], isInGame: index > 0, ...(index === 1 ? { song: MIKA } : {}) }));
    const entries = buildEntries([{ kind: 'songs-not-synced', at: AT, reason: 'no-answer', songs }]);
    expect(entries.map(getActivityEntryText)).toEqual(['Couldn’t sync 10 songs']);
    expect(entries[0]?.details.map((detail) => [detail.label, detail.value, detail.names?.length ?? 0])).toEqual([['The old steps stay', '', 9], ['Not in your game yet', '', 1], ['Next try', 'On your next sync', 0]]);
    expect(entries[0]?.details[0]?.names?.[0]).toBe('Night Drive by @mika_steps · calm');
  });

  it('says the same for one song’s own event, as the website keeps them', () => {
    const event: ActivityEvent = { librarySongId: 'night', kind: 'failed', at: AT, folderPath: ['superstep', 'Night Drive'], failure: 'download-failed', message: 'A sentence.', reason: 'no-answer', isInGame: true };
    expect(buildEntries([event])).toMatchObject([{ kind: 'could-not-sync', textBefore: 'Couldn’t sync ', highlightedText: 'Night Drive' }]);
  });

  it('keeps today’s words for a problem of the computer, and for lines an older Sync saved', () => {
    const saved: ActivityEvent = { librarySongId: 'night', kind: 'failed', at: AT, folderPath: ['superstep', 'Night Drive'], failure: 'download-failed', message: 'An old sentence.' };
    expect(buildEntries([saved, { ...saved, failure: 'disk-full', message: 'Your disk is full.' }]).map((entry) => [getActivityEntryText(entry), entry.summaryText])).toEqual([['Couldn’t save Night Drive', 'Your disk is full.'], ['Couldn’t save Night Drive', 'An old sentence.']]);
  });

  it('never shows the code word of a failure', () => {
    const [entry] = buildEntries([{ librarySongId: 'night', kind: 'failed', at: AT, folderPath: ['superstep', 'Night Drive'], failure: 'not-ours', message: 'A sentence.' }]);
    expect(entry?.details).toEqual([{ label: 'Folder', value: 'Songs/superstep/Night Drive' }]);
  });

  it.each([
    ['no-answer', true, 'Couldn’t reach superstep', 'Maybe your internet is off. We try again by ourselves.'],
    ['our-error', true, 'superstep had an error', 'It’s not your internet. We try again by ourselves.'],
    ['our-error', false, 'superstep had an error', 'It’s not your internet.'],
  ] as const)('tells %s of the whole library (trying by itself: %s)', (reason, isTryingByItself, title, summary) => {
    const [entry] = buildEntries([{ kind: 'library-not-read', at: AT, reason, isTryingByItself }]);
    expect([entry && getActivityEntryText(entry), entry?.summaryText, entry?.kind]).toEqual([title, summary, reason]);
  });
});

describe('the head after a sync that went wrong', () => {
  const NIGHT_FAILED: SongFailure = { librarySongId: 'night', partyListId: null, reason: 'no-answer' };
  const UPDATED: ActivityEvent = { librarySongId: 'low', kind: 'updated', at: '', folderPath: [] };

  it.each<[string, FinishedSyncFailureView, string]>([
    ['no song, no answer', { reason: 'no-answer', failedSongCount: 10, otherSongCount: null, hasSongsInGame: true }, 'NO ANSWERCouldn’t sync 10 songsCouldn’t reach superstep. Maybe your internet is off. Your songs stay in the game.'],
    ['no song, our error', { reason: 'our-error', failedSongCount: 10, otherSongCount: null, hasSongsInGame: true }, 'MISSCouldn’t sync 10 songssuperstep had an error. It’s not your internet. Your songs stay in the game.'],
    ['only some songs', { reason: 'our-error', failedSongCount: 4, otherSongCount: 19, hasSongsInGame: true }, 'MISSCouldn’t sync 4 songssuperstep had an error. It’s not your internet. The other 19 are in your game.'],
    ['the computer’s fault', { reason: null, failedSongCount: 4, otherSongCount: 19, hasSongsInGame: true }, 'MISSCouldn’t sync 4 songsThe other 19 are in your game.'],
    ['one song, by its name', { reason: 'our-error', failedSongCount: 1, failedSongTitle: 'Night Drive', otherSongCount: 1, hasSongsInGame: true }, 'MISSCouldn’t sync Night Drivesuperstep had an error. It’s not your internet. The other one is in your game.'],
    ['one song while the others stay', { reason: 'no-answer', failedSongCount: 1, failedSongTitle: 'Night Drive', otherSongCount: null, hasSongsInGame: true, hasOtherSongsInGame: true }, 'NO ANSWERCouldn’t sync Night DriveCouldn’t reach superstep. Maybe your internet is off. Your songs stay in the game.'],
    ['one song, the only one in the game', { reason: 'no-answer', failedSongCount: 1, failedSongTitle: 'Night Drive', otherSongCount: null, hasSongsInGame: true, hasOtherSongsInGame: false }, 'NO ANSWERCouldn’t sync Night DriveCouldn’t reach superstep. Maybe your internet is off.'],
    ['one song and an empty game', { reason: 'no-answer', failedSongCount: 1, otherSongCount: null, hasSongsInGame: false }, 'NO ANSWERCouldn’t sync 1 songCouldn’t reach superstep. Maybe your internet is off.'],
  ])('says it for %s, and never PERFECT!', (_name, failure, text) => {
    const onTryAgain = vi.fn();
    render(<JudgmentFlash syncedCount={19} needsYouCount={0} failure={failure} onSeeActivity={vi.fn()} onDismiss={vi.fn()} onTryAgain={onTryAgain} />);
    expect(screen.getByRole('status').textContent).toBe(`${text}View activityTry again`);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onTryAgain).toHaveBeenCalledOnce();
  });

  it('counts a song once, and the others that are in the game now', () => {
    const finalPlan = { songPlans: [buildPlan({ librarySongId: 'night', status: 'syncing' }), buildPlan({ librarySongId: 'low', status: 'synced' })], forgetActions: [] };
    const songFailures: SongFailure[] = [NIGHT_FAILED, { ...NIGHT_FAILED, partyListId: 'party', reason: 'our-error' }];
    const record = buildRecord(['night', 'low', 'left-the-library']);
    expect(buildFinishedSyncView({ finalPlan, songFailures, record, events: [UPDATED] }).failure).toEqual({ reason: 'our-error', failedSongCount: 1, failedSongTitle: null, otherSongCount: 2, hasSongsInGame: true, hasOtherSongsInGame: true });
    expect(buildFinishedSyncView({ finalPlan, songFailures: [NIGHT_FAILED], record, events: [] }).failure).toMatchObject({ reason: 'no-answer', failedSongCount: 1, otherSongCount: null, hasSongsInGame: true });
    expect(buildFinishedSyncView({ finalPlan, songFailures: [], record, events: [] })).toEqual({ syncedCount: 1, needsYouCount: 1, failure: null });
  });

  it('knows the name of the only failed song, also of one that is only in a party list', () => {
    const outcome = { finalPlan: { songPlans: [], forgetActions: [] }, record: buildRecord(['night']), events: [], librarySongs: [NIGHT_DRIVE], partyLists: [{ partyListId: 'party', slug: 'maya', name: 'Maya’s birthday', gameFolderName: 'Party - Maya', endsAt: null, songs: [LOW_TIDE] }] };
    const lowFailed: SongFailure = { librarySongId: 'low', partyListId: 'party', reason: 'no-answer' };
    expect(buildFinishedSyncView({ ...outcome, songFailures: [NIGHT_FAILED] }).failure).toMatchObject({ failedSongTitle: 'Night Drive', hasOtherSongsInGame: false });
    expect(buildFinishedSyncView({ ...outcome, songFailures: [lowFailed] }).failure).toMatchObject({ failedSongTitle: 'Low Tide', hasOtherSongsInGame: true });
    expect(buildFinishedSyncView({ ...outcome, songFailures: [NIGHT_FAILED, lowFailed] }).failure).toMatchObject({ failedSongCount: 2, failedSongTitle: null });
  });
});

describe('the tray', () => {
  const FAULT = { songPlans: [], libraryFaultReason: 'no-answer', songFailures: [{ librarySongId: 'a', partyListId: 'party', reason: 'other' }] } as const;

  it('says paused, syncing, the fault, what needs the player and synced, in that order', () => {
    expect(getTrayStatus({ ...FAULT, isPaused: true, isSyncing: true })).toBe('paused');
    expect(getTrayStatus({ ...FAULT, isPaused: false, isSyncing: true })).toBe('syncing');
    expect(getTrayStatus({ ...FAULT, isPaused: false, isSyncing: false })).toBe('no-answer');
    expect(getTrayStatus({ ...FAULT, isPaused: false, isSyncing: false, libraryFaultReason: 'our-error' })).toBe('our-error');
    expect(getTrayStatus({ ...FAULT, isPaused: false, isSyncing: false, libraryFaultReason: null })).toBe('needs-attention');
    expect(getTrayStatus({ isPaused: false, isSyncing: false, songPlans: [] })).toBe('synced');
  });

  it('never says synced before superstep answered', () => {
    expect(getTrayStatus({ isPaused: false, isSyncing: false, songPlans: [], hasLibraryAnswered: false })).toBe('needs-attention');
  });
});

describe('a party list whose songs couldn’t sync, or keep the player’s own steps', () => {
  const PARTY: SyncPartyList = { partyListId: 'party', slug: 'maya', name: 'Maya’s birthday', gameFolderName: 'Party - Maya', endsAt: null, songs: [NIGHT_DRIVE, LOW_TIDE] };
  const buildFolderPlan = (songPlans: SongPlan[]): PartyFolderPlan => ({ partyListId: 'party', listName: PARTY.name, baseName: 'Party - Maya', groupName: 'Party - Maya', isSynced: true, songPlans, forgetActions: [] });
  const view = (options: { songPlans: SongPlan[]; partyList?: SyncPartyList; songFailures?: SongFailure[]; isSyncing?: boolean }) => buildPartyFolderViews({ partyFolderPlans: [buildFolderPlan(options.songPlans)], partyLists: [options.partyList ?? PARTY], record: buildEmptyInstalledSongsRecord(), now: new Date(), songFailures: options.songFailures, isSyncing: options.isSyncing })[0];

  it('counts them, and a copy whose update failed is still in the game', () => {
    const songPlans = [buildPlan({ librarySongId: 'night', status: 'syncing', actions: [{ kind: 'update', librarySongId: 'night', at: ['Party - Maya', 'Night Drive'], chartVersion: 'v2' }] }), buildPlan({ librarySongId: 'low', status: 'needs-audio' })];
    const songFailures: SongFailure[] = [{ librarySongId: 'night', partyListId: 'party', reason: 'no-answer' }];
    expect(view({ songPlans, songFailures })).toMatchObject({ songCountText: '1 song in your game', needsYouText: '1 couldn’t sync · 1 needs audio' });
    expect(view({ songPlans, songFailures, isSyncing: true })?.needsYouText).toBe('1 needs audio');
  });

  it('names the copies with own steps, but not one superstep hides and has no steps for', () => {
    const songPlans = [buildPlan({ librarySongId: 'night', status: 'you-edited-this' }), buildPlan({ librarySongId: 'low', status: 'you-edited-this' })];
    expect(view({ songPlans })?.songsWithOwnSteps).toEqual([{ librarySongId: 'night', title: 'Night Drive' }, { librarySongId: 'low', title: 'Low Tide' }]);
    expect(view({ songPlans, partyList: { ...PARTY, songs: [NIGHT_DRIVE, { ...LOW_TIDE, hidden: { message: '' } }] } })?.songsWithOwnSteps).toHaveLength(1);
  });
});
