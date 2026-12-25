import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { buildEmptyInstalledSongsRecord, buildSongsPath, withInstalledSong, type LibrarySongDetails, type SongPlan } from '@dancedance/sync-core';
import { getSongCountsByStatus, getVisibleSongRows, NO_SONG_FILTERS } from '../songs/song-filters';
import { SongList } from '../songs/song-list';
import { buildSongDetailsById, buildSongRows, getTrayStatus, type SongViewInput } from './build-sync-views';

const NIGHT_DRIVE: LibrarySongDetails = { librarySongId: 'night', slug: 'night-drive', title: 'Night Drive', artist: 'Lumen Park', album: null, genre: 'Electronic', lengthSeconds: 221, levels: [2, 4, 6, 9, null], bpm: 118, videoId: null, chartVersion: 'v1', imageKinds: [], hasFingerprint: true };
const SYNCED_PLAN: SongPlan = { librarySongId: 'night', status: 'synced', actions: [], isWaitingForAddon: false };
const LEFT_PLAN: SongPlan = { librarySongId: 'harbor', status: 'removed-from-library', actions: [], isWaitingForAddon: false };

/** Night Drive is in the library; Harbor Lights left it, and its copy is still in the game. */
function buildInput(leftPlan: SongPlan = LEFT_PLAN): SongViewInput {
  const record = withInstalledSong({ record: buildEmptyInstalledSongsRecord(), installedSong: { librarySongId: 'harbor', chartVersion: 'v3', installId: 'i', folderPath: buildSongsPath('superstep', 'Harbor Lights (2)'), chartHashesByFileName: {}, music: { fileName: 'music.ogg', shiftSeconds: 0 }, installedAt: '2026-12-24T10:00:00Z' } });
  return { librarySongs: [NIGHT_DRIVE], songPlans: [SYNCED_PLAN, leftPlan], audioResultsBySongId: new Map(), record, pickedSongIds: new Set(), addonNamesBySourceId: new Map() };
}

describe('a song that left the library and is still in the game', () => {
  it('has a row, named by its folder, after the library’s songs', () => {
    const rows = buildSongRows(buildInput());
    expect(rows.map((row) => [row.title, row.status])).toEqual([['Night Drive', 'synced'], ['Harbor Lights (2)', 'removed-from-library']]);
    expect(rows[1]).toMatchObject({ artist: '', genre: null, levels: [null, null, null, null, null] });
  });

  it('has details that say where its copy is, and nothing Sync doesn’t know', () => {
    expect(buildSongDetailsById(buildInput()).harbor).toMatchObject({ gameFolderPath: 'Songs/superstep/Harbor Lights (2)', chartVersionText: 'Version v3', lengthText: '—', bpmText: '—', album: null });
  });

  it('counts under its own status and is found by every filter that fits it', () => {
    const rows = buildSongRows(buildInput());
    expect(Object.fromEntries(getSongCountsByStatus(rows))).toEqual({ 'synced': 1, 'removed-from-library': 1 });
    expect(getVisibleSongRows({ rows, filters: { ...NO_SONG_FILTERS, status: 'removed-from-library' } })).toHaveLength(1);
    expect(getVisibleSongRows({ rows, filters: { ...NO_SONG_FILTERS, genre: 'Electronic' } }).map((row) => row.title)).toEqual(['Night Drive']);
  });

  it('offers "Remove from game" and "Keep" on its row', () => {
    const onSongAction = vi.fn();
    render(<SongList rows={buildSongRows(buildInput())} isSyncing={false} selectedSongId={null} onOpenSongDetails={vi.fn()} onSongAction={onSongAction} />);
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove from game' }));
    expect(onSongAction.mock.calls).toEqual([[{ librarySongId: 'harbor', action: 'keep-in-game' }], [{ librarySongId: 'harbor', action: 'remove-from-game' }]]);
  });

  it('asks nothing more once the player chose "Keep", in its row and in the tray', () => {
    const keptPlan = { ...LEFT_PLAN, isKeptInGame: true };
    expect(buildSongRows(buildInput(keptPlan))[1]).toMatchObject({ status: 'removed-from-library', statusActions: [] });
    expect(getTrayStatus({ isSyncing: false, isPaused: false, songPlans: [SYNCED_PLAN, LEFT_PLAN] })).toBe('needs-attention');
    expect(getTrayStatus({ isSyncing: false, isPaused: false, songPlans: [SYNCED_PLAN, keptPlan] })).toBe('synced');
  });

  it('shows the site’s own sentence when superstep hides the song, known from a party list', () => {
    const partyLists = [{ partyListId: 'party', slug: 'friday', name: 'Friday', gameFolderName: 'Party - Friday', endsAt: null, songs: [{ ...NIGHT_DRIVE, librarySongId: 'harbor', hidden: { message: 'The team removed this version.' } }] }];
    expect(buildSongRows({ ...buildInput(), partyLists }).map((row) => row.note)).toEqual([null, 'The team removed this version.']);
    expect(buildSongDetailsById({ ...buildInput(), partyLists }).harbor?.statusNote).toBe('The team removed this version.');
  });

  it('keeps its row and its buttons while a removal that failed waits for the next sync', () => {
    const failedRemoval: SongPlan = { ...LEFT_PLAN, status: 'syncing', actions: [{ kind: 'remove', librarySongId: 'harbor', at: ['superstep', 'Harbor Lights (2)'] }] };
    expect(buildSongRows(buildInput(failedRemoval))[1]).toMatchObject({ status: 'removed-from-library' });
  });
});
