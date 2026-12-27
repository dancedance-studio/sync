import type { ReactElement } from 'react';
import { ArrowReceptor } from '../icons/arrow-receptor';
import { Icon } from '../icons/icon';
import { joinClassNames } from '../shared/class-names';
import { GreenPillButton } from '../shared/green-pill-button';
import { ToggleSwitch } from '../shared/small-parts';
import type { ConnectedGameView, SyncPlatform } from '../sync-ui-types';

export interface AudioSourcesSummaryView {
  sourceNames: readonly string[];
}

export interface LastSyncView {
  /** For example "Today, 18:42". */
  timeText: string;
  /** For example "2 hours ago". */
  noteText: string;
}

export interface BackgroundSyncView {
  isOn: boolean;
  onToggle: (isOn: boolean) => void;
}

export interface SyncTopBarProps {
  platform: SyncPlatform;
  game: ConnectedGameView;
  audioSources: AudioSourcesSummaryView;
  lastSync: LastSyncView | null;
  isSyncing: boolean;
  /** Grey, while superstep can't be read: the box about that has the button that tries again. */
  isSyncNowOff?: boolean;
  onSyncNow: () => void;
  onChangeGame: () => void;
  onManageAudioSources: () => void;
  /** Desktop only. */
  backgroundSync?: BackgroundSyncView;
}

export function SyncTopBar(props: SyncTopBarProps): ReactElement {
  const sourceCount = props.audioSources.sourceNames.length;
  return (
    <section className={joinClassNames('sv-sync-panel sv-sync-top-bar', props.platform === 'desktop' && 'sv-sync-top-bar--desktop')} aria-label="Sync status">
      <div className="sv-sync-top-bar-block">
        <span className="sv-sync-label">Game</span>
        <span className="sv-sync-row">
          <ArrowReceptor direction="up" size={22} className="sv-sync-receptor--arrow" />
          <b>{props.game.gameName}</b>
          <button className="sv-sync-link-button sv-sync-link-button--small" type="button" onClick={props.onChangeGame} aria-label={`Change game (${props.game.gameName})`}>Change</button>
        </span>
        <span className="sv-sync-mono sv-sync-ellipsis sv-sync-top-bar-folder" title={props.game.songsFolderPath}>{props.game.songsFolderPath}</span>
      </div>
      <div className="sv-sync-top-bar-block sv-sync-top-bar-audio">
        <span className="sv-sync-label">Audio</span>
        <span className="sv-sync-row">
          <b>{sourceCount === 1 ? '1 source' : `${String(sourceCount)} sources`}</b>
          <button className="sv-sync-link-button sv-sync-link-button--small" type="button" onClick={props.onManageAudioSources} aria-label="Manage music and addons">Manage</button>
        </span>
        <span className="sv-sync-ellipsis">{props.audioSources.sourceNames.join(' · ')}</span>
      </div>
      <div className="sv-sync-top-bar-block">
        <span className="sv-sync-label">Last sync</span>
        <b className="sv-sync-tabular">{props.isSyncing ? 'Now' : (props.lastSync?.timeText ?? 'Never')}</b>
        <span>{props.isSyncing ? 'Syncing…' : (props.lastSync?.noteText ?? 'Press Sync now to start')}</span>
      </div>
      {props.backgroundSync && <BackgroundSyncRow backgroundSync={props.backgroundSync} />}
      <SyncNowButton isSyncing={props.isSyncing} isOff={props.isSyncNowOff} onSyncNow={props.onSyncNow} />
    </section>
  );
}

const BACKGROUND_SYNC_HELP_TEXT = 'Keeps syncing from the tray when this window is closed.';

/** A small window has no room for the help text, so it is the row's tooltip too. */
function BackgroundSyncRow({ backgroundSync }: { backgroundSync: BackgroundSyncView }): ReactElement {
  return (
    <div className="sv-sync-top-bar-block sv-sync-background-sync" title={BACKGROUND_SYNC_HELP_TEXT}>
      <ToggleSwitch isOn={backgroundSync.isOn} onToggle={backgroundSync.onToggle} labelledById="sv-sync-background-sync-label" />
      <b id="sv-sync-background-sync-label">Background sync: {backgroundSync.isOn ? 'On' : 'Off'}</b>
      <span>{BACKGROUND_SYNC_HELP_TEXT}</span>
    </div>
  );
}

/** The green Sync now pill; while syncing it says so, shows the four-arrow loader in place of its icon, and waits. */
export function SyncNowButton({ isSyncing, isOff = false, onSyncNow }: { isSyncing: boolean; isOff?: boolean; onSyncNow: () => void }): ReactElement {
  return (
    <GreenPillButton className={joinClassNames('sv-sync-now-button', isOff && 'sv-sync-now-button--off')} onClick={onSyncNow} isBusy={isSyncing} isDisabled={isOff} icon={<Icon name="refresh" size={20} strokeWidth={2.4} />}>
      {isSyncing ? 'Syncing…' : 'Sync now'}
    </GreenPillButton>
  );
}
