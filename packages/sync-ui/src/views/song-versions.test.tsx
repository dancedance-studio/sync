import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi, type Mock } from 'vitest';
import { buildEmptyInstalledSongsRecord, buildKnownSong, WITHHELD_VERSION, type ActivityEvent, type InstalledSong, type LibrarySongDetails, type PlayerVersion, type SongPlan, type VersionWithdrawal } from '@dancedance/sync-core';
import { ActivityScreen } from '../activity/activity-screen';
import { SongDetailsDrawer } from '../songs/song-details-drawer';
import { SongList } from '../songs/song-list';
import { buildActivityEntries, buildSongDetailsById, buildSongRows, getActivityEntryText, type SongViewInput } from './build-sync-views';

const OWN: LibrarySongDetails = { librarySongId: 'own', slug: 'night-drive', title: 'Night Drive', artist: 'Lumen Park', album: null, genre: 'Electronic', lengthSeconds: 221, levels: [1, 3, 6, 9, 12], bpm: 118, videoId: null, chartVersion: 'v1', imageKinds: [], hasFingerprint: true, songPageId: 'page_night' };
const MIKA = buildVersion({ librarySongId: 'mika', makerName: '@mika_steps', label: 'calm', ladderStatus: 'pending' });
const FOX = buildVersion({ librarySongId: 'fox', makerName: '@stepfox', numberOnPage: 3, ladderStatus: 'ranked' });
/** As Sync knows it once the team hid or removed it. */
const WITHHELD: LibrarySongDetails = { ...MIKA, playerVersion: WITHHELD_VERSION };
/** As a site from before versions sends it. */
const OLD: LibrarySongDetails = { ...OWN, librarySongId: 'old', songPageId: undefined };

function buildVersion({ librarySongId, makerName, kind = 'named', ...version }: { librarySongId: string; makerName: string; kind?: string } & Partial<PlayerVersion>): LibrarySongDetails {
  return { ...OWN, librarySongId, playerVersion: { maker: { kind, name: makerName }, label: null, numberOnPage: null, ladderStatus: null, ...version } };
}

function buildCopy(song: LibrarySongDetails): InstalledSong {
  return { librarySongId: song.librarySongId, chartVersion: 'v1', installId: song.librarySongId, folderPath: ['superstep', `Night Drive ${song.librarySongId}`], chartHashesByFileName: {}, music: { fileName: 'music.ogg', shiftSeconds: 0 }, installedAt: '2026-12-25T10:00:00Z', known: buildKnownSong(song) };
}

/** Every song given is in the game; the ones in leftSongs are no longer in the library. */
function buildInput({ librarySongs, leftSongs = [], withdrawal }: { librarySongs: LibrarySongDetails[]; leftSongs?: LibrarySongDetails[]; withdrawal?: VersionWithdrawal }): SongViewInput {
  const plans = [...librarySongs.map((song): SongPlan => ({ librarySongId: song.librarySongId, status: 'update-available', actions: [], isWaitingForAddon: false })), ...leftSongs.map((song): SongPlan => ({ librarySongId: song.librarySongId, status: 'removed-from-library', actions: [], isWaitingForAddon: false }))];
  const record = { ...buildEmptyInstalledSongsRecord(), installedSongs: [...librarySongs, ...leftSongs].map(buildCopy).map((copy) => (withdrawal ? { ...copy, known: { ...copy.known, withdrawal } } : copy)) };
  return { librarySongs, songPlans: plans, audioResultsBySongId: new Map(), record, pickedSongIds: new Set(), addonNamesBySourceId: new Map(), shouldNameMakers: true };
}

function renderRows(input: SongViewInput): HTMLElement[] {
  render(<SongList rows={buildSongRows(input)} isSyncing={false} selectedSongId={null} onOpenSongDetails={vi.fn()} onSongAction={vi.fn()} />);
  return within(screen.getByRole('list', { name: 'Your superstep songs' })).getAllByRole('listitem');
}

function getLines(row: HTMLElement | undefined): (string | undefined)[] {
  return ['.sv-sync-song-title', '.sv-sync-song-by', '.sv-sync-song-tags'].map((selector) => row?.querySelector(selector)?.textContent);
}

describe('the rows of two versions of one song', () => {
  it('both name their maker, and the player’s one has its label and step', () => {
    const rows = renderRows(buildInput({ librarySongs: [OWN, MIKA] }));
    expect(rows.map(getLines)).toEqual([['Night Drive', 'Lumen Park·by superstep', undefined], ['Night Drive', 'Lumen Park·by @mika_steps', 'calmPending']]);
  });

  it('go back to the short row when the other version is gone, without the genre', () => {
    expect(renderRows(buildInput({ librarySongs: [OWN] })).map(getLines)).toEqual([['Night Drive', 'Lumen Park', undefined]]);
  });

  it('show the site’s number, and words instead of a name for an anonymous maker', () => {
    const anonymous = buildVersion({ librarySongId: 'anonymous', kind: 'anonymous', makerName: 'an anonymous player', label: 'one foot' });
    const rows = renderRows(buildInput({ librarySongs: [FOX, anonymous] }));
    expect(rows.map(getLines)).toEqual([['Night Drive', 'Lumen Park·by @stepfox', '#3Ranked'], ['Night Drive', 'Lumen Park·by an anonymous player', 'one foot']]);
    expect(rows.map((row) => row.querySelector('.sv-sync-song-maker-name')?.textContent)).toEqual(['@stepfox', undefined]);
  });

  it('name nobody for songs of an older answer', () => {
    expect(renderRows(buildInput({ librarySongs: [OLD] })).map(getLines)).toEqual([['Night Drive', 'Lumen Park', undefined]]);
  });

  it('say everything in the help text and to a screen reader, and so does each button', () => {
    const [row] = renderRows(buildInput({ librarySongs: [MIKA], leftSongs: [FOX] }));
    expect(row?.title).toBe('Night Drive · Lumen Park · by @mika_steps · calm · Pending');
    expect(screen.getByRole('button', { name: 'Night Drive, Lumen Park, by @mika_steps, calm, Pending — details' }).title).toBe(row?.title);
    expect(screen.getByRole('button', { name: 'Update now, Night Drive by @mika_steps, calm' }).textContent).toBe('Update now');
    expect(screen.getByRole('button', { name: 'Remove from game, Night Drive by @stepfox, #3' }).textContent).toBe('Remove from game');
    expect(screen.getByRole('button', { name: 'Keep, Night Drive by @stepfox, #3' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Sync, Night Drive by @mika_steps, calm' })).toBeDefined();
  });

  it('put a Hebrew name, artist, maker and label each in its own <bdi>', () => {
    const hebrew = { ...buildVersion({ librarySongId: 'hebrew', makerName: '@נועה', label: 'רגוע' }), title: 'שמש של חצות', artist: 'תמר אור' };
    const [row] = renderRows(buildInput({ librarySongs: [hebrew] }));
    expect([...(row?.querySelectorAll('bdi') ?? [])].map((name) => name.textContent)).toEqual(['שמש של חצות', 'תמר אור', '@נועה', 'רגוע']);
  });

  it('stay as they were on a platform that doesn’t ask for makers', () => {
    const rows = buildSongRows({ ...buildInput({ librarySongs: [OWN, MIKA] }), shouldNameMakers: undefined });
    expect(rows.every((row) => !('version' in row))).toBe(true);
    render(<SongList rows={rows} isSyncing={false} selectedSongId={null} onOpenSongDetails={vi.fn()} onSongAction={vi.fn()} />);
    expect(screen.getAllByText('Lumen Park · Electronic')).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Update now' })).toHaveLength(2);
  });
});

describe('the row of a version its maker took off the site', () => {
  it('stays a normal row for a player who has it, with the maker and the label and no step', () => {
    const takenOffSong = buildVersion({ librarySongId: 'mika', makerName: '@mika_steps', label: 'calm', ladderStatus: null });
    const input = buildInput({ librarySongs: [takenOffSong] });
    const [row] = renderRows({ ...input, songPlans: input.songPlans.map((songPlan) => ({ ...songPlan, status: 'synced' })) });
    expect(getLines(row)).toEqual(['Night Drive', 'Lumen Park·by @mika_steps', 'calm']);
    expect(row?.querySelector('.sv-sync-song-step-tag')).toBeNull();
    expect(row?.className).not.toContain('sv-sync-song-row--gone');
    expect(row?.textContent).toContain('Synced');
    expect(row?.textContent).not.toContain('Removed from library');
  });
});

describe('the grey row of a version that left the library', () => {
  it('because the player took it out keeps the maker and the label, without the step', () => {
    const rows = renderRows(buildInput({ librarySongs: [OWN], leftSongs: [MIKA] }));
    expect(rows.map(getLines)).toEqual([['Night Drive', 'Lumen Park·by superstep', undefined], ['Night Drive', 'Lumen Park·by @mika_steps', 'calm']]);
    expect(rows[1]?.className).toContain('sv-sync-song-row--gone');
    expect(rows[1]?.querySelector('.sv-sync-levels')?.textContent).toBe('136912');
  });

  it.each(['removed-for-good', 'hidden'] as const)('because the team withdrew it (%s) says "by another player" and nothing else', (withdrawal) => {
    const rows = renderRows(buildInput({ librarySongs: [], leftSongs: [WITHHELD], withdrawal }));
    expect(rows.map(getLines)).toEqual([['Night Drive', 'Lumen Park·by another player', undefined]]);
    expect(rows[0]?.className).toContain('sv-sync-song-row--gone');
  });
});

const LAST_LINE = 'Only its folder in the game goes. Your own music file stays.';

function getExplanation(question: HTMLElement): (string | null)[] {
  return [...question.querySelectorAll('p')].map((line) => line.textContent);
}

describe('the question before a song is removed', () => {
  function openQuestion({ input, librarySongId, onSongAction = vi.fn() }: { input: SongViewInput; librarySongId: string; onSongAction?: () => void }): HTMLElement {
    const details = buildSongDetailsById(input)[librarySongId];
    if (!details) throw new Error(`No details for ${librarySongId}.`);
    render(<SongDetailsDrawer details={details} onClose={vi.fn()} onSongAction={onSongAction} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove from my game' }));
    return screen.getByRole('alertdialog');
  }

  const OLD_2 = { ...OLD, librarySongId: 'old-2' };
  const OLD_3 = { ...OLD, librarySongId: 'old-3' };
  const ANONYMOUS = buildVersion({ librarySongId: 'anonymous', kind: 'anonymous', makerName: 'an anonymous player' });
  const VERSION_TITLE = 'Remove this version of “Night Drive”?';
  const ONLY_TITLE = 'Remove “Night Drive” from your game?';
  const FOLDER_LINE = 'Its folder: Songs/superstep/Night Drive old';

  it.each([
    ['one other version, by superstep', [MIKA, OWN], VERSION_TITLE, 'Lumen Park·by @mika_steps', [`The other one, by superstep, stays in your game. ${LAST_LINE}`]],
    ['one other version, by a player', [OWN, FOX], VERSION_TITLE, 'Lumen Park·by superstep', [`The other one, by @stepfox, stays in your game. ${LAST_LINE}`]],
    ['one other version, by an anonymous player', [OWN, ANONYMOUS], VERSION_TITLE, 'Lumen Park·by superstep', [`The other one, by an anonymous player, stays in your game. ${LAST_LINE}`]],
    ['two other versions', [FOX, OWN, MIKA], VERSION_TITLE, 'Lumen Park·by @stepfox', [`The 2 other versions stay in your game. ${LAST_LINE}`]],
    ['the only version, by a player', [MIKA], ONLY_TITLE, 'Lumen Park·by @mika_steps', [LAST_LINE]],
    ['the only version, by superstep', [OWN], ONLY_TITLE, undefined, [LAST_LINE]],
    ['no maker known, no other version', [OLD], ONLY_TITLE, 'Lumen Park', [FOLDER_LINE, LAST_LINE]],
    ['no maker known, one other', [OLD, OLD_2], VERSION_TITLE, 'Lumen Park', [FOLDER_LINE, `The other version stays in your game. ${LAST_LINE}`]],
    ['no maker known, two others', [OLD, OLD_2, OLD_3], VERSION_TITLE, 'Lumen Park', [FOLDER_LINE, `The 2 other versions stay in your game. ${LAST_LINE}`]],
  ])('%s', (_case, librarySongs, title, secondLine, explanation) => {
    const question = openQuestion({ input: buildInput({ librarySongs }), librarySongId: librarySongs[0]?.librarySongId ?? '' });
    expect(screen.getByRole('alertdialog', { name: title })).toBe(question);
    expect(getLines(question)[1]).toBe(secondLine);
    expect(getExplanation(question)).toEqual(explanation);
  });

  it.each([
    ['removed-for-good' as const, ['It’s off the site for good, so you can’t download it again.', LAST_LINE]],
    ['hidden' as const, ['The team is looking at it, so you can’t download it right now.', LAST_LINE]],
    ['unknown' as const, [LAST_LINE]],
  ])('says first why a version can’t be downloaded again: %s', (withdrawal, explanation) => {
    const question = openQuestion({ input: buildInput({ librarySongs: [], leftSongs: [WITHHELD], withdrawal }), librarySongId: 'mika' });
    expect(getLines(question)[1]).toBe('Lumen Park·by another player');
    expect(getExplanation(question)).toEqual(explanation);
  });

  it('removes by the id of the version', () => {
    const onSongAction = vi.fn();
    const question = openQuestion({ input: buildInput({ librarySongs: [OWN, MIKA] }), librarySongId: 'mika', onSongAction });
    fireEvent.click(within(question).getByRole('button', { name: 'Remove' }));
    expect(onSongAction.mock.calls).toEqual([[{ librarySongId: 'mika', action: 'remove-from-game' }]]);
  });

  it('keeps its count while it is open', () => {
    const [before, after] = [buildInput({ librarySongs: [OWN, MIKA] }), buildInput({ librarySongs: [OWN, MIKA, FOX] })].map((input) => buildSongDetailsById(input).mika);
    if (!before || !after) throw new Error('No details.');
    const { rerender } = render(<SongDetailsDrawer details={before} onClose={vi.fn()} onSongAction={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove from my game' }));
    rerender(<SongDetailsDrawer details={after} onClose={vi.fn()} onSongAction={vi.fn()} />);
    expect(getExplanation(screen.getByRole('alertdialog'))[0]).toContain('The other one, by superstep,');
  });
});

describe('"Remove from game" on a grey row', () => {
  const REMOVE_MIKA = 'Remove from game, Night Drive by @mika_steps, calm';
  const REMOVE_FOX = 'Remove from game, Night Drive by @stepfox, #3';

  function renderGreyRows({ drawer }: { drawer?: ReactNode } = {}): Mock {
    const onSongAction = vi.fn();
    render(<SongList rows={buildSongRows(buildInput({ librarySongs: [OWN], leftSongs: [MIKA, FOX] }))} isSyncing={false} selectedSongId={null} onOpenSongDetails={vi.fn()} onSongAction={onSongAction} drawer={drawer} />);
    return onSongAction;
  }

  function clickButton(name: string): HTMLElement {
    const button = screen.getByRole('button', { name });
    button.focus();
    fireEvent.click(button);
    return button;
  }

  it('asks first, in its row, and removes that version by its id', () => {
    const onSongAction = renderGreyRows();
    const button = clickButton(REMOVE_MIKA);
    expect(onSongAction).not.toHaveBeenCalled();
    const question = screen.getByRole('alertdialog', { name: 'Remove this version of “Night Drive”?' });
    expect(button.closest('li')).toBe(question.closest('li'));
    expect(getExplanation(question)).toEqual([`The 2 other versions stay in your game. ${LAST_LINE}`]);
    expect(question.contains(document.activeElement)).toBe(true);
    fireEvent.click(within(question).getByRole('button', { name: 'Remove' }));
    expect(onSongAction.mock.calls).toEqual([[{ librarySongId: 'mika', action: 'remove-from-game' }]]);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it.each(['Cancel', 'Escape'])('closes on %s, and the button has the focus again', (way) => {
    const onSongAction = renderGreyRows();
    const button = clickButton(REMOVE_MIKA);
    const question = screen.getByRole('alertdialog');
    if (way === 'Cancel') fireEvent.click(within(question).getByRole('button', { name: 'Cancel' }));
    else fireEvent.keyDown(within(question).getByRole('button', { name: 'Remove' }), { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(button);
    expect(onSongAction).not.toHaveBeenCalled();
  });

  it('asks one question at a time, also beside the song’s details', () => {
    const details = buildSongDetailsById(buildInput({ librarySongs: [OWN], leftSongs: [MIKA, FOX] })).own;
    if (!details) throw new Error('No details.');
    const onClose = vi.fn();
    renderGreyRows({ drawer: <SongDetailsDrawer details={details} onClose={onClose} onSongAction={vi.fn()} /> });
    for (const name of [REMOVE_MIKA, REMOVE_FOX, 'Remove from my game', REMOVE_MIKA]) {
      clickButton(name);
      expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    }
    clickButton('Remove from my game');
    fireEvent.keyDown(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }), { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Remove from my game' }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each([['the row', REMOVE_MIKA], ['the song’s details', 'Remove from my game']])('removes nothing when a player presses Enter twice, in %s', (_place, buttonName) => {
    const details = buildSongDetailsById(buildInput({ librarySongs: [OWN], leftSongs: [MIKA, FOX] })).own;
    if (!details) throw new Error('No details.');
    const onDrawerAction = vi.fn();
    const onSongAction = renderGreyRows({ drawer: <SongDetailsDrawer details={details} onClose={vi.fn()} onSongAction={onDrawerAction} /> });
    clickButton(buttonName);
    expect(screen.getByRole('alertdialog').contains(document.activeElement)).toBe(true);
    // Enter on a button is a click on it.
    if (document.activeElement) fireEvent.click(document.activeElement);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onSongAction).not.toHaveBeenCalled();
    expect(onDrawerAction).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: buttonName }));
  });

  it('leaves "Keep" working at once', () => {
    const onSongAction = renderGreyRows();
    clickButton('Keep, Night Drive by @mika_steps, calm');
    expect(onSongAction.mock.calls).toEqual([[{ librarySongId: 'mika', action: 'keep-in-game' }]]);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});

describe('the Activity lines of versions', () => {
  const LINE: ActivityEvent = { librarySongId: 'mika', kind: 'added', at: '2026-12-25T10:00:00Z', folderPath: ['superstep', 'Night Drive'] };
  const SONG = { title: 'Night Drive', makerName: '@mika_steps', labelText: 'calm' };

  function getTexts(event: ActivityEvent): string[] {
    return buildActivityEntries({ events: [event], librarySongs: [{ ...MIKA, title: 'A newer title' }], shouldNameMakers: true }).map(getActivityEntryText);
  }

  it.each([
    [{ ...LINE, song: SONG }, 'Added Night Drive by @mika_steps · calm'],
    [{ ...LINE, kind: 'updated' as const, song: SONG }, 'Updated Night Drive by @mika_steps · calm'],
    [{ ...LINE, kind: 'removed' as const, song: { ...SONG, makerName: 'superstep', labelText: null } }, 'Removed Night Drive by superstep'],
    [{ ...LINE, song: { title: 'Neon Overdrive', makerName: null, labelText: null } }, 'Added Neon Overdrive'],
    [{ ...LINE, kind: 'moved' as const, song: SONG }, 'Moved Night Drive by @mika_steps · calm to superstep'],
  ])('say the words that were saved: %#', (event, text) => {
    expect(getTexts(event)).toEqual([text]);
  });

  it('stay as they are when they were saved before versions', () => {
    expect(getTexts(LINE)).toEqual(['Added A newer title to superstep']);
  });

  it('look the same on the screen, each name in its own <bdi>', () => {
    render(<ActivityScreen entries={buildActivityEntries({ events: [{ ...LINE, song: SONG }], librarySongs: [], shouldNameMakers: true })} wasCopied={false} onCopyDetails={vi.fn()} hasOlderEntries={false} onShowOlder={vi.fn()} />);
    const line = document.querySelector('.sv-sync-timeline-text');
    expect(line?.textContent).toBe('Added Night Drive by @mika_steps · calm');
    expect([...(line?.querySelectorAll('bdi') ?? [])].map((name) => name.textContent)).toEqual(['@mika_steps', 'calm']);
    expect(document.querySelector('.sv-sync-timeline-summary')?.textContent).toBe('Songs/superstep/Night Drive');
  });
});
