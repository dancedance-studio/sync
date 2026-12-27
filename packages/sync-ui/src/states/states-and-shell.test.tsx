/// <reference types="vite/client" />
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FAKE_GAME, FAKE_SONG_ROWS } from '../fake-data/fake-sync-data';
import { PhoneStatusView } from '../phone/phone-status-view';
import { SyncShell } from '../shell/sync-shell';
import { SyncTopBar } from '../shell/sync-top-bar';
import { SyncLoadingPanel } from '../songs/sync-home-screen';
import syncUiCss from '../styles/sync-ui.css?raw';
import { DiskFullState, EmptyLibraryState, NeedsAudioBanner, PermissionLostState, SongFolderLockedState, SongsFolderMissingState } from './empty-and-error-states';

describe('empty and error states', () => {
  it('each says what happened and offers the next step', () => {
    const onAction = vi.fn();
    render(
      <>
        <EmptyLibraryState libraryHref="https://superstep.example/library" />
        <PermissionLostState onReconnect={onAction} />
        <SongsFolderMissingState previousSongsFolderPath={FAKE_GAME.songsFolderPath} onChooseFolder={onAction} />
        <DiskFullState neededSpaceText="48 MB" songCount={3} driveName="C:" onTryAgain={onAction} />
        <SongFolderLockedState songTitle="Watch Me Glow" onTryAgain={onAction} />
      </>,
    );
    expect(screen.getByRole('link', { name: 'Browse the library' }).getAttribute('href')).toBe('https://superstep.example/library');
    expect(screen.getByRole('heading', { name: 'Permission needed' })).toBeDefined();
    expect(screen.getByText(FAKE_GAME.songsFolderPath)).toBeDefined();
    expect(screen.getByText(/Nothing was half-written/).textContent).toContain('3 songs');
    expect(screen.getByText(/Close it to update/)).toBeDefined();
    for (const button of screen.getAllByRole('button')) fireEvent.click(button);
    expect(onAction).toHaveBeenCalledTimes(4);
  });

  it('gathers many songs without audio into one banner', () => {
    const onAddMusicFolder = vi.fn();
    render(<NeedsAudioBanner songCount={17} onAddMusicFolder={onAddMusicFolder} onDismiss={vi.fn()} />);
    expect(screen.getByRole('status').textContent).toContain('17songs need audio');
    fireEvent.click(screen.getByRole('button', { name: 'Add music folder' }));
    expect(onAddMusicFolder).toHaveBeenCalledOnce();
  });
});

describe('PhoneStatusView', () => {
  it('shows status and counters but no Sync button', () => {
    render(<PhoneStatusView computerName="LIVING-ROOM-PC" gameName="StepMania 5 LTEK" overallStatus="synced" lastSyncText="2 hours ago" syncedCount={14} needsAudioCount={3} updateCount={2} songs={FAKE_SONG_ROWS.slice(0, 3)} />);
    expect(screen.getByText('Syncing needs a computer.', { exact: false }).textContent).toBe('Syncing needs a computer. Open superstep Sync on LIVING-ROOM-PC, or open superstep.gg/sync in a browser on a computer.');
    expect(screen.queryByText(/Chrome|Edge/)).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('SyncTopBar in a small window of the app', () => {
  const SMALL_WINDOW_CSS = /@media \(max-width: 999px\) \{\n(.*?)\n\}/s.exec(syncUiCss)?.[1] ?? '';

  it('keeps "Change" and the switch, whose explanation is a tooltip, and leaves out the folder and the audio', () => {
    render(<SyncTopBar platform="desktop" game={FAKE_GAME} audioSources={{ sourceNames: ['My music folder'] }} lastSync={null} isSyncing={false} onSyncNow={vi.fn()} onChangeGame={vi.fn()} onManageAudioSources={vi.fn()} backgroundSync={{ isOn: true, onToggle: vi.fn() }} />);
    const hiddenSelectors = (/^(.*) \{ display: none; \}$/m.exec(SMALL_WINDOW_CSS)?.[1] ?? '').split(', ');
    const hiddenTexts = hiddenSelectors.map((selector) => document.querySelector(selector.trim())?.textContent);
    expect(hiddenTexts).toEqual([FAKE_GAME.songsFolderPath, 'Audio1 sourceManageMy music folder', 'Keeps syncing from the tray when this window is closed.']);
    expect(screen.getByRole('button', { name: /^Change game/ }).matches(hiddenSelectors.join(', '))).toBe(false);
    expect(screen.getByRole('switch', { name: 'Background sync: On' }).parentElement?.title).toBe('Keeps syncing from the tray when this window is closed.');
  });

  it('changes nothing on the website', () => {
    const selectors = SMALL_WINDOW_CSS.split('\n').flatMap((rule) => (rule.split('{')[0] ?? '').split(','));
    expect(selectors.length).toBeGreaterThan(0);
    expect(selectors.every((selector) => selector.includes('.sv-sync-top-bar--desktop'))).toBe(true);
  });
});

describe('SyncShell', () => {
  it('on the website, shows the Sync menu with Generators but without Account', () => {
    const onNavigate = vi.fn();
    render(<SyncShell platform="website" currentScreen="songs" onNavigate={onNavigate}><p>screen</p></SyncShell>);
    const navigation = screen.getByRole('navigation', { name: 'Sync' });
    expect(navigation.textContent).toBe('SongsMusic & addonsGeneratorsFolder layoutActivity');
    expect(screen.getByRole('link', { name: 'Songs' }).getAttribute('aria-current')).toBe('page');
    fireEvent.click(screen.getByRole('link', { name: 'Activity' }));
    expect(onNavigate).toHaveBeenCalledWith('activity');
  });

  it('in the desktop app, adds Account, Options, the banner and the tray status', () => {
    render(
      <SyncShell platform="desktop" currentScreen="account" onNavigate={vi.fn()} banner={<div>banner here</div>} desktopSidebar={{ game: FAKE_GAME, trayStatus: 'needs-attention', playerName: 'Noa' }}>
        <p>screen</p>
      </SyncShell>,
    );
    expect(screen.getByRole('link', { name: 'Account' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('navigation', { name: 'Sync' }).textContent).toBe('SongsMusic & addonsGeneratorsFolder layoutActivityAccountOptions');
    expect(screen.getByText('banner here')).toBeDefined();
    expect(screen.getByText('Needs attention')).toBeDefined();
  });
});

describe('the Sync page header', () => {
  it('on the website, shows the eyebrow, the title and the router’s link to the intro, with no browser chip', () => {
    const onOpen = vi.fn((event: { preventDefault: () => void }) => { event.preventDefault(); });
    render(<SyncShell platform="website" currentScreen="generators" onNavigate={vi.fn()} aboutSyncLink={{ href: '/sync/about', onOpen }}><p>screen</p></SyncShell>);
    expect(screen.getByText('superstep Sync')).toBeDefined();
    expect(screen.getByRole('heading', { level: 1, name: 'Sync to my game' })).toBeDefined();
    const aboutLink = screen.getByRole('link', { name: 'What Sync can do →' });
    expect(aboutLink.getAttribute('href')).toBe('/sync/about');
    fireEvent.click(aboutLink);
    expect(onOpen).toHaveBeenCalledOnce();
    expect(screen.queryByText(/Chrome|Edge/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Generators' }).getAttribute('aria-current')).toBe('page');
  });

  it('in the desktop app, opens the intro on superstep in the browser', () => {
    render(<SyncShell platform="desktop" currentScreen="songs" onNavigate={vi.fn()}><p>screen</p></SyncShell>);
    const aboutLink = screen.getByRole('link', { name: 'What Sync can do →' });
    expect(aboutLink.getAttribute('href')).toBe('https://superstep.gg/sync/about');
    expect(aboutLink.getAttribute('target')).toBe('_blank');
  });

  it('in the desktop app, is one slim row with a thin line under it: the eyebrow, then the link, and no big title', () => {
    render(<SyncShell platform="desktop" currentScreen="songs" onNavigate={vi.fn()}><p>screen</p></SyncShell>);
    const header = document.querySelector('.sv-sync-page-header--desktop');
    expect([...(header?.children ?? [])].map((child) => child.textContent)).toEqual(['superstep Sync', 'What Sync can do →']);
    expect(document.querySelector('.sv-sync-display-title')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).className).toBe('sv-sync-visually-hidden');
    expect(syncUiCss).toMatch(/\.sv-sync-page-header--desktop \{[^}]*border-bottom: 1px solid #1a1f2d;/);
  });
});

describe('loading', () => {

  it('shows the receptor loader while Sync reads the songs', () => {
    render(<SyncLoadingPanel />);
    expect(screen.getByRole('status').textContent).toBe('Loading your songs…');
  });
});
