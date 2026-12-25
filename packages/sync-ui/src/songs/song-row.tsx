import { useRef, type ReactElement, type RefObject } from 'react';
import { Icon } from '../icons/icon';
import { joinClassNames } from '../shared/class-names';
import { FourArrowLoader } from '../shared/four-arrow-loader';
import { CoverArt } from '../shared/cover-art';
import { DifficultyLevelBadges } from '../shared/difficulty-levels';
import { getSongStatusActions, SONG_ACTION_LABELS } from '../status/song-status';
import { StatusChip } from '../status/status-chip';
import type { SongAction, SongRowView, SongSyncProgress, SongSyncStep } from '../sync-ui-types';
import { SongAudioSourceLabel } from './song-audio-source';
import { useRemovalQuestion } from './removal-question-state';
import { RemoveSongQuestion } from './remove-song-question';
import { getSongNameWithVersion, getSongRowTexts, SongVersionLines } from './song-version-text';

export const SONG_SYNC_STEP_LABELS: Readonly<Record<SongSyncStep, string>> = {
  'finding-audio': 'Finding audio',
  'checking-edit': 'Checking it’s the same edit',
  'lining-up': 'Lining up the steps',
  'writing-to-game': 'Writing to your game',
};
const SONG_SYNC_STEPS: readonly SongSyncStep[] = ['finding-audio', 'checking-edit', 'lining-up', 'writing-to-game'];

export interface SongActionRequest {
  librarySongId: string;
  action: SongAction;
}

export interface SongRowProps {
  row: SongRowView;
  isSelected: boolean;
  isSyncing: boolean;
  onOpenDetails: (librarySongId: string) => void;
  onSongAction: (request: SongActionRequest) => void;
}

export function SongRow({ row, isSelected, isSyncing, onOpenDetails, onSongAction }: SongRowProps): ReactElement {
  const question = useRemovalQuestion();
  const removeButtonRef = useRef<HTMLButtonElement>(null);
  const handleAction = (action: SongAction): void => { onSongAction({ librarySongId: row.librarySongId, action }); };
  const handleStatusAction = (action: SongAction): void => {
    if (action === 'remove-from-game' && row.removal) {
      question.open(row.removal);
      return;
    }
    question.close();
    handleAction(action);
  };
  const closeQuestion = (): void => {
    question.close();
    removeButtonRef.current?.focus();
  };
  // A row that no longer offers the removal (the song is back in the library, or is kept) has nothing to ask.
  const isAsking = question.isOpen && getOfferedActions(row).includes('remove-from-game');
  const openDetails = (): void => { onOpenDetails(row.librarySongId); };
  return (
    <li className={joinClassNames('sv-sync-song-row', isSelected && 'sv-sync-song-row--selected', row.status === 'removed-from-library' && 'sv-sync-song-row--gone', row.version && 'sv-sync-song-row--versions')} title={getHelpText(row)}>
      <CoverArt coverArtUrl={row.coverArtUrl} />
      {row.version ? <SongTitleWithVersion row={row} isSelected={isSelected} onOpenDetails={openDetails} /> : (
        <div className="sv-sync-song-title-block">
          <button className="sv-sync-song-title" type="button" dir="auto" aria-label={`${row.title} — details`} aria-expanded={isSelected} onClick={openDetails}>{row.title}</button>
          <span className="sv-sync-song-artist" dir="auto">{[row.artist, row.genre].filter(Boolean).join(' · ')}</span>
        </div>
      )}
      <DifficultyLevelBadges levels={row.levels} />
      <div className="sv-sync-song-status">
        {row.progress ? <SongProgress progress={row.progress} /> : <SongStatus row={row} isSyncing={isSyncing} removeButtonRef={removeButtonRef} onAction={handleStatusAction} />}
      </div>
      <SongAudioSourceLabel audioSource={row.audioSource} className="sv-sync-song-column--source" />
      <div className="sv-sync-song-hover-actions sv-sync-song-column--actions">
        <button className="sv-sync-icon-button" type="button" onClick={() => { handleAction('sync'); }} aria-label={row.version ? getActionLabelWithVersion({ action: 'sync', row }) : `Sync ${row.title}`} disabled={isSyncing}>
          <Icon name="spin" size={14} />Sync
        </button>
        <button className="sv-sync-icon-button" type="button" onClick={() => { handleAction('choose-audio'); }} aria-label={row.version ? getActionLabelWithVersion({ action: 'choose-audio', row }) : `Choose audio for ${row.title}`}>Choose audio…</button>
        <button className="sv-sync-icon-button" type="button" onClick={openDetails} aria-label={row.version ? `Details, ${getSongNameWithVersion(row)}` : `Details for ${row.title}`}>
          Details<Icon name="chevron" size={14} />
        </button>
      </div>
      {isAsking && question.removal && <RemoveSongQuestion song={row} gameFolderPath={question.removal.gameFolderPath} removal={question.removal} onRemove={() => { closeQuestion(); handleAction('remove-from-game'); }} onCancel={closeQuestion} />}
    </li>
  );
}

/** The first button also carries the help text, since the system shows it for the element that has the focus. */
function SongTitleWithVersion({ row, isSelected, onOpenDetails }: { row: SongRowView; isSelected: boolean; onOpenDetails: () => void }): ReactElement {
  return (
    <div className="sv-sync-song-title-block sv-sync-song-title-block--versions">
      <button className="sv-sync-song-title" type="button" title={getHelpText(row)} aria-label={`${getSongRowTexts(row).join(', ')} — details`} aria-expanded={isSelected} onClick={onOpenDetails}><bdi>{row.title}</bdi></button>
      <SongVersionLines row={row} isReadElsewhere />
    </div>
  );
}

function getHelpText(row: SongRowView): string | undefined {
  return row.version && getSongRowTexts(row).join(' · ');
}

/** The words on the button come first, so a player who speaks to the computer can say what they see. */
function getActionLabelWithVersion({ action, row }: { action: SongAction; row: SongRowView }): string {
  return `${SONG_ACTION_LABELS[action].replace('…', '')}, ${getSongNameWithVersion(row)}`;
}

function getOfferedActions(row: SongRowView): readonly SongAction[] {
  return row.statusActions ?? getSongStatusActions(row.status);
}

interface SongStatusProps {
  row: SongRowView;
  isSyncing: boolean;
  removeButtonRef: RefObject<HTMLButtonElement | null>;
  onAction: (action: SongAction) => void;
}

function SongStatus({ row, isSyncing, removeButtonRef, onAction }: SongStatusProps): ReactElement {
  const actions = isSyncing ? [] : getOfferedActions(row);
  return (
    <>
      <StatusChip status={row.status} />
      {actions.length > 0 && (
        <span className="sv-sync-status-actions">
          {actions.map((action) => (
            <button key={action} ref={action === 'remove-from-game' ? removeButtonRef : undefined} className="sv-sync-link-button sv-sync-link-button--tiny" type="button" aria-label={row.version && getActionLabelWithVersion({ action, row })} onClick={() => { onAction(action); }}>{SONG_ACTION_LABELS[action]}</button>
          ))}
        </span>
      )}
      {row.note && <span className="sv-sync-small sv-sync-muted">{row.note}</span>}
    </>
  );
}

function SongProgress({ progress }: { progress: SongSyncProgress }): ReactElement {
  if (progress.kind === 'waiting-in-line') {
    return (
      <span className="sv-sync-waiting">
        <Icon name="clock" size={14} />In line
      </span>
    );
  }
  const stepIndex = SONG_SYNC_STEPS.indexOf(progress.step);
  return (
    <div className="sv-sync-song-step">
      <span className="sv-sync-row">
        <FourArrowLoader size={12} />
        {SONG_SYNC_STEP_LABELS[progress.step]}…
      </span>
      <span className="sv-sync-step-dots" aria-hidden="true">
        {SONG_SYNC_STEPS.map((step, index) => <i key={step} className={index <= stepIndex ? 'sv-sync-step-dot--on' : undefined} />)}
      </span>
    </div>
  );
}
