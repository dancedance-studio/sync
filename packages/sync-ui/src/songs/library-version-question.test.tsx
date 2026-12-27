import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FAKE_GAME, FAKE_PARTY_FOLDERS } from '../fake-data/fake-sync-data';
import type { PartyFolderView, SongRowView } from '../sync-ui-types';
import { SyncHomeScreen } from './sync-home-screen';

const EDITED_ROW: SongRowView = { librarySongId: 'night', title: 'Night Drive', artist: 'Lumen Park', genre: 'House', coverArtUrl: null, levels: [1, 3, 5, 7, null], status: 'you-edited-this', audioSource: { kind: 'music-folder' }, addedAt: 0 };
const REMOVED_ROW: SongRowView = { ...EDITED_ROW, librarySongId: 'low-tide', title: 'Low Tide', status: 'removed-from-library', removal: { gameFolderPath: 'Songs/superstep/Low Tide', otherVersionCount: 0, otherMakerName: null, isMakerKnown: true, shouldShowRow: false, withdrawal: null } };
const QUESTION = 'Use the library’s steps for “Night Drive”?';

function buildPartyFolder(titles: string[]): PartyFolderView {
  const [partyFolder] = FAKE_PARTY_FOLDERS;
  if (!partyFolder) throw new Error('The fake data has no party folder.');
  return { ...partyFolder, partyListId: 'party_maya', listName: 'Maya’s birthday', songsWithOwnSteps: titles.map((title) => ({ librarySongId: title.toLowerCase(), title })) };
}

function renderScreen({ songs = [EDITED_ROW], partyFolders, isSyncing = false }: { songs?: SongRowView[]; partyFolders?: PartyFolderView[]; isSyncing?: boolean } = {}) {
  const [onSongAction, onPartyCopyAction] = [vi.fn(), vi.fn()];
  render(
    <SyncHomeScreen
      platform="desktop"
      topBar={{ game: FAKE_GAME, audioSources: { sourceNames: ['My music folder'] }, lastSync: null, onSyncNow: vi.fn(), onChangeGame: vi.fn(), onManageAudioSources: vi.fn() }}
      syncRun={isSyncing ? { currentSongNumber: 1, totalSongCount: 2, currentStepText: 'Writing to your game' } : null}
      finishedSync={null}
      onSeeActivity={vi.fn()}
      onDismissFinishedSync={vi.fn()}
      songs={songs}
      partyFolders={partyFolders}
      selectedSongDetails={null}
      onOpenSongDetails={vi.fn()}
      onCloseSongDetails={vi.fn()}
      onSongAction={onSongAction}
      onPartyCopyAction={onPartyCopyAction}
    />,
  );
  return { onSongAction, onPartyCopyAction };
}

describe('"Use library version" on a song’s row', () => {
  it('asks first, starting on "Keep mine", and replaces only after a second press', () => {
    const { onSongAction } = renderScreen();
    fireEvent.click(screen.getByRole('button', { name: 'Use library version' }));
    const question = screen.getByRole('alertdialog', { name: QUESTION });
    expect(question.textContent).toBe(`${QUESTION}Your own changes go away.Use library versionKeep mine`);
    expect(document.activeElement).toBe(within(question).getByRole('button', { name: 'Keep mine' }));
    expect(onSongAction).not.toHaveBeenCalled();
    fireEvent.click(within(question).getByRole('button', { name: 'Use library version' }));
    expect(onSongAction.mock.calls).toEqual([[{ librarySongId: 'night', action: 'replace-with-dancedance' }]]);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it.each([
    ['Escape', () => { fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' }); }],
    ['"Keep mine"', () => { fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Keep mine' })); }],
  ])('keeps the player’s steps with %s, also after an earlier press that still waits', (_name, answer) => {
    const { onSongAction } = renderScreen();
    fireEvent.click(screen.getByRole('button', { name: 'Use library version' }));
    answer();
    expect(onSongAction.mock.calls).toEqual([[{ librarySongId: 'night', action: 'keep-mine' }]]);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Use library version' }));
  });
});

describe('a party list with the player’s own steps', () => {
  it('names the one song, and "Use library version" is about that copy in that list only', () => {
    const { onSongAction, onPartyCopyAction } = renderScreen({ partyFolders: [buildPartyFolder(['Night Drive'])] });
    const partyLists = screen.getByRole('region', { name: 'Party lists' });
    expect(within(partyLists).getByText(/keeps your own steps/).textContent).toBe('Night Drive keeps your own steps, also when the library has newer ones.');
    fireEvent.click(within(partyLists).getByRole('button', { name: 'Use library version, Night Drive, Maya’s birthday' }));
    const question = within(partyLists).getByRole('alertdialog', { name: QUESTION });
    expect(document.activeElement).toBe(within(question).getByRole('button', { name: 'Keep mine' }));
    expect(onPartyCopyAction).not.toHaveBeenCalled();
    fireEvent.click(within(question).getByRole('button', { name: 'Use library version' }));
    expect(onPartyCopyAction.mock.calls).toEqual([[{ partyListId: 'party_maya', librarySongId: 'night drive', action: 'replace-with-dancedance' }]]);
    expect(onSongAction).not.toHaveBeenCalled();
  });

  it('keeps them with Escape, and gives the focus back', () => {
    const { onPartyCopyAction } = renderScreen({ partyFolders: [buildPartyFolder(['Night Drive'])] });
    const askButton = screen.getByRole('button', { name: /^Use library version, Night Drive/ });
    fireEvent.click(askButton);
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    expect(onPartyCopyAction.mock.calls).toEqual([[{ partyListId: 'party_maya', librarySongId: 'night drive', action: 'keep-mine' }]]);
    expect(document.activeElement).toBe(askButton);
  });

  it('counts two or more, and names them behind "View them"', () => {
    renderScreen({ partyFolders: [buildPartyFolder(['Night Drive', 'Glass Coast'])] });
    expect(screen.getByText(/keep your own steps/).textContent).toBe('2 songs keep your own steps, also when the library has newer ones.');
    expect(screen.queryByText('Glass Coast')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'View them' }));
    expect(screen.getByRole('button', { name: 'Use library version, Glass Coast, Maya’s birthday' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Hide them' }));
    expect(screen.queryByText('Glass Coast')).toBeNull();
  });

  it('asks one question at a time on the whole screen', () => {
    renderScreen({ songs: [EDITED_ROW, REMOVED_ROW], partyFolders: [buildPartyFolder(['Glass Coast'])] });
    fireEvent.click(screen.getByRole('button', { name: /^Use library version, Glass Coast/ }));
    fireEvent.click(within(screen.getByRole('list', { name: 'Your superstep songs' })).getByRole('button', { name: 'Use library version' }));
    expect(screen.getByRole('alertdialog', { name: QUESTION })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Remove from game' }));
    expect(screen.getByRole('alertdialog', { name: 'Remove “Low Tide” from your game?' })).toBeDefined();
  });

  it('has nothing to press while a sync runs, and says nothing without such steps', () => {
    renderScreen({ partyFolders: [buildPartyFolder(['Night Drive'])], isSyncing: true });
    expect(screen.getByText(/keeps your own steps/)).toBeDefined();
    expect(screen.queryByRole('button', { name: /Use library version/ })).toBeNull();
  });

  it('says nothing without such steps', () => {
    renderScreen({ partyFolders: [buildPartyFolder([])] });
    expect(screen.queryByText(/your own steps/)).toBeNull();
  });
});
