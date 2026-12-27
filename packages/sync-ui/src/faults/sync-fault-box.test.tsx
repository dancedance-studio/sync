import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FAKE_GAME, FAKE_PARTY_FOLDERS, FAKE_SONG_ROWS } from '../fake-data/fake-sync-data';
import { SyncHomeScreen, type SyncHomeScreenProps } from '../songs/sync-home-screen';
import { SyncFaultBox } from './sync-fault-box';
import { SyncFaultLine } from './sync-fault-line';
import { getFailedSongsGroupReasonOrNull, getFailedSongsGroupTitle, getFailedSongStateText } from './sync-fault-words';

function renderHomeScreen(overrides: Partial<SyncHomeScreenProps> = {}): { onSyncNow: ReturnType<typeof vi.fn> } {
  const onSyncNow = vi.fn();
  render(
    <SyncHomeScreen
      platform="desktop"
      topBar={{ game: FAKE_GAME, audioSources: { sourceNames: ['My music folder'] }, lastSync: { timeText: 'Yesterday, 21:10', noteText: '12 hours ago' }, onSyncNow, onChangeGame: vi.fn(), onManageAudioSources: vi.fn() }}
      syncRun={null}
      finishedSync={null}
      onSeeActivity={vi.fn()}
      onDismissFinishedSync={vi.fn()}
      libraryFault={{ reason: 'no-answer', hasSongsInGame: true, isTryingByItself: true }}
      songs={[]}
      emptyState={<p>Your library is empty</p>}
      partyFolders={FAKE_PARTY_FOLDERS}
      selectedSongDetails={null}
      onOpenSongDetails={vi.fn()}
      onCloseSongDetails={vi.fn()}
      onSongAction={vi.fn()}
      {...overrides}
    />,
  );
  return { onSyncNow };
}

describe('SyncFaultBox', () => {
  it.each([
    ['no-answer', 'NO ANSWERCouldn’t reach superstepYour songs stay in the game. Maybe your internet is off.We try again by ourselves.'],
    ['our-error', 'MISSsuperstep had an errorYour songs stay in the game. It’s not your internet.We try again by ourselves.'],
  ] as const)('says %s in the designer’s words', (reason, text) => {
    render(<SyncFaultBox reason={reason} hasSongsInGame isTryingByItself onTryAgain={vi.fn()} />);
    expect(screen.getByRole('alert').textContent).toBe(text);
  });

  it('promises nothing that isn’t so: no songs that stay, and no trying by itself on the website', () => {
    render(<SyncFaultBox reason="no-answer" hasSongsInGame={false} onTryAgain={vi.fn()} />);
    expect(screen.getByRole('alert').textContent).toBe('NO ANSWERCouldn’t reach superstepMaybe your internet is off.');
  });

  it.each([
    ['the box', (props: { isTryingAgain?: boolean; onTryAgain: () => void }) => <SyncFaultBox reason="no-answer" hasSongsInGame {...props} />],
    ['the line', (props: { isTryingAgain?: boolean; onTryAgain: () => void }) => <SyncFaultLine reason="no-answer" {...props} />],
  ])('says that it tries, keeps the focus and the words, and can’t be pressed twice, in %s', (_name, renderFault) => {
    const onTryAgain = vi.fn();
    const { rerender } = render(renderFault({ onTryAgain }));
    const button = screen.getByRole('button', { name: 'Try again' });
    button.focus();
    fireEvent.click(button);
    rerender(renderFault({ isTryingAgain: true, onTryAgain }));
    fireEvent.click(screen.getByRole('button', { name: 'Trying again…' }));
    expect(onTryAgain).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(button);
    expect(screen.getByText(/^Couldn’t reach superstep/)).toBeDefined();
  });
});

describe('SyncFaultLine', () => {
  it.each([
    ['no-answer', true, 'NO ANSWERCouldn’t reach superstep. Maybe your internet is off. We try again by ourselves.'],
    ['our-error', true, 'MISSsuperstep had an error. It’s not your internet. We try again by ourselves.'],
    ['our-error', false, 'MISSsuperstep had an error. It’s not your internet.'],
  ] as const)('says %s in one line (trying by itself: %s)', (reason, isTryingByItself, text) => {
    render(<SyncFaultLine reason={reason} isTryingByItself={isTryingByItself} onTryAgain={vi.fn()} />);
    expect(screen.getByRole('alert').textContent).toBe(text);
  });
});

describe('the Songs screen while superstep can’t be read', () => {
  it('shows the box in the place of the list: no empty library, no numbers, no filters, and Sync now is off', () => {
    const { onSyncNow } = renderHomeScreen();
    expect(screen.queryByText('Your library is empty')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Filter by status' })).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Party lists' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Sync now' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onSyncNow).toHaveBeenCalledOnce();
  });

  it('is one line above the list of an earlier sync, without that sync’s PERFECT!', () => {
    const { onSyncNow } = renderHomeScreen({ songs: FAKE_SONG_ROWS, finishedSync: { syncedCount: 8, needsYouCount: 4 } });
    const line = screen.getByRole('region', { name: 'Couldn’t reach superstep' });
    expect(line.textContent).toBe('NO ANSWERCouldn’t reach superstep. Maybe your internet is off. We try again by ourselves.Try again');
    const list = screen.getByRole('list', { name: 'Your superstep songs' });
    expect(line.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText('PERFECT!')).toBeNull();
    fireEvent.click(within(line).getByRole('button', { name: 'Try again' }));
    expect(onSyncNow).toHaveBeenCalledOnce();
  });

  it('keeps the box while it tries, and "Last sync" stays the last one that worked', () => {
    renderHomeScreen({ syncRun: { currentSongNumber: 0, totalSongCount: 0, currentStepText: 'Reading your library…' } });
    expect(within(screen.getByRole('region', { name: 'Couldn’t reach superstep' })).getByRole('button', { name: 'Trying again…' })).toBeDefined();
    expect(screen.getByText('Yesterday, 21:10')).toBeDefined();
    expect(screen.queryByText('Syncing…')).toBeNull();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });
});

describe('the words for a list of songs that couldn’t sync', () => {
  it('are the designer’s', () => {
    expect([getFailedSongStateText({ isInGame: true }), getFailedSongStateText({ isInGame: false }), getFailedSongsGroupTitle(10)]).toEqual(['The old steps stay', 'Not in your game yet', '10 couldn’t sync']);
    expect([getFailedSongsGroupReasonOrNull('no-answer'), getFailedSongsGroupReasonOrNull('our-error'), getFailedSongsGroupReasonOrNull(null)]).toEqual(['Couldn’t reach superstep. Maybe your internet is off.', 'superstep had an error. It’s not your internet.', null]);
  });
});
