import { describe, expect, it } from 'vitest';
import { buildEmptyInstalledSongsRecord, buildSongsPath, withInstalledSong, type LibrarySongDetails } from '@dancedance/sync-core';
import { buildActivityEntries, buildLayoutViews, buildSongDetailsById, buildSongRows, describeShift, getDayText, getTrayStatus, type SongViewInput } from './build-sync-views';

const CHEAP_THRILLS: LibrarySongDetails = { librarySongId: 'a', slug: 'cheap-thrills', title: 'Cheap Thrills', artist: 'Sia', album: null, genre: 'Pop', lengthSeconds: 224, levels: [2, 4, 6, 9, null], bpm: 90, videoId: null, chartVersion: 'v1', imageKinds: [], hasFingerprint: true };
const BUNNY: LibrarySongDetails = { ...CHEAP_THRILLS, librarySongId: 'b', slug: 'bunny', title: 'Big Buck Bunny', artist: 'Blender', genre: 'Electronic' };
const RECORD = withInstalledSong({ record: buildEmptyInstalledSongsRecord(), installedSong: { librarySongId: 'a', chartVersion: 'v1', installId: 'i', folderPath: buildSongsPath('superstep', 'Cheap Thrills'), chartHashesByFileName: {}, music: { fileName: 'music.ogg', shiftSeconds: 0.5 }, installedAt: '2026-10-24T10:00:00Z' } });

function buildInput(overrides: Partial<SongViewInput> = {}): SongViewInput {
  return {
    librarySongs: [CHEAP_THRILLS, BUNNY],
    songPlans: [{ librarySongId: 'a', status: 'synced', actions: [], isWaitingForAddon: false }, { librarySongId: 'b', status: 'needs-audio', actions: [], isWaitingForAddon: true }],
    audioResultsBySongId: new Map([['b', { match: { kind: 'not-found', isWaitingForAddon: true }, addonMessages: ['Indie Tapes isn’t answering. We’ll try again later.'], pageLinks: [] }]]),
    record: RECORD,
    pickedSongIds: new Set(),
    addonNamesBySourceId: new Map(),
    ...overrides,
  };
}

describe('song views', () => {
  it('gives each song its status, levels, audio source and waiting note', () => {
    const rows = buildSongRows(buildInput());
    expect(rows.map((row) => [row.title, row.status, row.audioSource.kind, row.note])).toEqual([
      ['Cheap Thrills', 'synced', 'music-folder', null],
      ['Big Buck Bunny', 'needs-audio', 'none', 'Indie Tapes isn’t answering. We’ll try again later.'],
    ]);
    expect(rows[0]?.levels).toEqual([2, 4, 6, 9, null]);
  });

  it('names the addon a song’s audio came from', () => {
    const rows = buildSongRows(buildInput({ audioResultsBySongId: new Map([['b', { match: { kind: 'matched', sourceId: 'file:x', shiftSeconds: 0 }, addonMessages: [], pageLinks: [] }]]), addonNamesBySourceId: new Map([['file:x', 'Open Audio Links']]) }));
    expect(rows[1]?.audioSource).toEqual({ kind: 'addon', addonName: 'Open Audio Links' });
  });

  it('describes the timing shift and where the song lives', () => {
    const details = buildSongDetailsById(buildInput());
    expect(details.a?.audioMatch.timingText).toBe('Moved the steps 0.50 s later to fit your copy.');
    expect(details.a?.gameFolderPath).toBe('Songs/superstep/Cheap Thrills');
    expect(details.a?.bpmText).toBe('90 BPM');
    expect(describeShift(-0.18)).toBe('Moved the steps 0.18 s earlier to fit your copy.');
    expect(describeShift(0.001)).toContain('nothing to move');
  });
});

describe('activity and layout views', () => {
  it('writes activity lines newest first, with the problem for a failed song', () => {
    const entries = buildActivityEntries({
      events: [
        { librarySongId: 'a', kind: 'added', at: '2026-10-24T10:00:00Z', folderPath: ['superstep', 'Cheap Thrills'] },
        { librarySongId: 'b', kind: 'failed', at: '2026-10-24T10:05:00Z', folderPath: ['superstep', 'Big Buck Bunny'], failure: 'disk-full', message: 'Your disk is full.' },
      ],
      librarySongs: [CHEAP_THRILLS, BUNNY],
    });
    expect(entries.map((entry) => `${entry.textBefore}${entry.highlightedText}${entry.textAfter}`)).toEqual(['Couldn’t save Big Buck Bunny', 'Added Cheap Thrills to superstep']);
    expect(entries[0]?.kind).toBe('write-failed');
    expect(entries[0]?.summaryText).toBe('Your disk is full.');
  });

  it('counts the songs each layout would move, with "song" for one', () => {
    const views = buildLayoutViews({ librarySongs: [CHEAP_THRILLS], record: RECORD, playerGroupNames: ['Pop'] });
    expect(views.movingSongCountsByLayout).toEqual({ 'one-group': 0, 'by-genre': 1, 'by-artist': 1, 'my-groups': 1 });
    expect(views.previewsByLayout['by-genre'].groups[0]).toMatchObject({ groupName: 'superstep - Pop' });
    expect(views.previewsByLayout['by-genre'].groups[0]?.tagText).toBeUndefined();
    expect(views.previewsByLayout['one-group'].groups[0]).toMatchObject({ groupName: 'superstep', tagText: '1 song' });
  });

  it('previews My groups: the biggest groups with their counts, then Ungrouped', () => {
    const songs: LibrarySongDetails[] = [
      { ...CHEAP_THRILLS, groupFolderName: 'Warm-up' },
      { ...BUNNY, groupFolderName: 'Warm-up' },
      { ...BUNNY, librarySongId: 'c', groupFolderName: 'Marathon night' },
      { ...BUNNY, librarySongId: 'd', groupFolderName: 'J-Pop faves' },
      { ...BUNNY, librarySongId: 'e', groupFolderName: 'Chill' },
      { ...BUNNY, librarySongId: 'f', groupFolderName: null },
    ];
    const preview = buildLayoutViews({ librarySongs: songs, record: RECORD, playerGroupNames: [] }).previewsByLayout['my-groups'];
    expect(preview.groups.map((group) => [group.groupName, group.tagText, group.isUngrouped ?? false])).toEqual([
      ['Warm-up', '2', false],
      ['Chill', '1', false],
      ['J-Pop faves', '1', false],
      ['Ungrouped', '1', true],
    ]);
    expect(preview.moreGroupsText).toBe('+ 1 more group');
  });

  it('colours each of My groups like the site, cyan for a colour it doesn’t know, and never Ungrouped', () => {
    const songs: LibrarySongDetails[] = [
      { ...CHEAP_THRILLS, groupFolderName: 'Warm-up', groupColorKey: 'green' },
      { ...BUNNY, librarySongId: 'c', groupFolderName: 'Marathon night', groupColorKey: 'pink' },
      { ...BUNNY, librarySongId: 'd', groupFolderName: 'J-Pop faves', groupColorKey: 'teal' },
      { ...BUNNY, librarySongId: 'e', groupFolderName: null, groupColorKey: null },
    ];
    const preview = buildLayoutViews({ librarySongs: songs, record: RECORD, playerGroupNames: [] }).previewsByLayout['my-groups'];
    expect(Object.fromEntries(preview.groups.map((group) => [group.groupName, group.folderColorHex ?? null]))).toEqual({
      'Warm-up': '#2cff00',
      'Marathon night': '#ff32f8',
      'J-Pop faves': null,
      'Ungrouped': null,
    });
  });

  it('names the day of an entry: today, yesterday, then the date', () => {
    const now = new Date(2026, 9, 27, 13, 0);
    expect(getDayText({ at: new Date(2026, 9, 27, 0, 5), now })).toBe('Today');
    expect(getDayText({ at: new Date(2026, 9, 26, 23, 59), now })).toBe('Yesterday');
    expect(getDayText({ at: new Date(2026, 9, 20, 19, 2), now })).toBe('Oct 20');
    expect(getDayText({ at: new Date(2025, 9, 20, 19, 2), now })).toBe('Oct 20, 2025');
  });

  it('shows the tray status', () => {
    expect(getTrayStatus({ isSyncing: false, isPaused: false, songPlans: buildInput().songPlans })).toBe('needs-attention');
    expect(getTrayStatus({ isSyncing: true, isPaused: false, songPlans: [] })).toBe('syncing');
    expect(getTrayStatus({ isSyncing: false, isPaused: true, songPlans: [] })).toBe('paused');
  });
});
