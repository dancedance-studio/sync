import { SYNC_FAULT_MESSAGES, type SyncFaultReason } from '@dancedance/sync-core';
import type { ReactElement } from 'react';
import { getFailedSongsTitle, SONGS_STAY_TEXT } from '../faults/sync-fault-words';
import { joinClassNames } from '../shared/class-names';
import { usePrefersReducedMotion } from './reduced-motion';

export type JudgmentWord = 'FLAWLESS!!' | 'PERFECT!' | 'GREAT' | 'MISS' | 'NO ANSWER';

const JUDGMENT_CLASS_NAMES: Readonly<Record<JudgmentWord, string>> = {
  'FLAWLESS!!': 'sv-sync-judgment--flawless',
  'PERFECT!': 'sv-sync-judgment--perfect',
  'GREAT': 'sv-sync-judgment--great',
  'MISS': 'sv-sync-judgment--miss',
  'NO ANSWER': 'sv-sync-judgment--no-answer',
};

/** A judgment word in the game's style. It flashes once, or simply appears when the system asks for less motion. */
export function JudgmentText({ word, size = 'large' }: { word: JudgmentWord; size?: 'large' | 'medium' | 'small' }): ReactElement {
  const shouldReduceMotion = usePrefersReducedMotion();
  return <span className={joinClassNames('sv-sync-judgment', JUDGMENT_CLASS_NAMES[word], `sv-sync-judgment--${size}`, !shouldReduceMotion && 'sv-sync-judgment--flash')}>{word}</span>;
}

export function getSyncJudgmentWord(needsYouCount: number): JudgmentWord {
  return needsYouCount === 0 ? 'FLAWLESS!!' : 'PERFECT!';
}

/** null: the fault wasn't superstep's answer. */
export function getSyncFaultJudgmentWord(reason: SyncFaultReason | null): JudgmentWord {
  return reason === 'no-answer' ? 'NO ANSWER' : 'MISS';
}

/** The songs a sync couldn't bring, for its head (buildFinishedSyncView). */
export interface FinishedSyncFailureView {
  /** 'our-error' when songs failed for both reasons; null when none failed for superstep's answer. */
  reason: SyncFaultReason | null;
  failedSongCount: number;
  /** Every other song that is in the game now, once this sync brought at least one; null when it brought none. */
  otherSongCount: number | null;
  hasSongsInGame: boolean;
  /** The one song that couldn't sync, for "Couldn’t sync Night Drive"; without it, or with more songs, the head counts them. */
  failedSongTitle?: string | null;
  /** False when nothing but the failed songs is in the game: a head about one song then says nothing about others. */
  hasOtherSongsInGame?: boolean;
}

export interface JudgmentFlashProps {
  syncedCount: number;
  needsYouCount: number;
  /** Set when a song couldn't sync: the head then says so, never PERFECT! or FLAWLESS!!. */
  failure?: FinishedSyncFailureView | null;
  onSeeActivity: () => void;
  onDismiss: () => void;
  /** For "Try again"; without it a head about a failure has no such button. */
  onTryAgain?: () => void;
}

/** The end of a sync: FLAWLESS!! when every song synced, PERFECT! when some need the player, else what went wrong. */
export function JudgmentFlash({ failure, onTryAgain, ...props }: JudgmentFlashProps): ReactElement {
  if (failure) return <FailedSyncHead failure={failure} onSeeActivity={props.onSeeActivity} onTryAgain={onTryAgain} />;
  return <CheckedSyncHead {...props} />;
}

function FailedSyncHead({ failure, onSeeActivity, onTryAgain }: { failure: FinishedSyncFailureView; onSeeActivity: () => void; onTryAgain?: () => void }): ReactElement {
  return (
    <section className="sv-sync-panel sv-sync-judgment-panel" role="status">
      <JudgmentText word={getSyncFaultJudgmentWord(failure.reason)} />
      <div className="sv-sync-judgment-text">
        <b>{failure.failedSongCount === 1 && failure.failedSongTitle ? <>Couldn’t sync <bdi>{failure.failedSongTitle}</bdi></> : getFailedSongsTitle(failure.failedSongCount)}</b>
        <span className="sv-sync-small sv-sync-muted">{[failure.reason && SYNC_FAULT_MESSAGES[failure.reason], getSongsInGameText(failure)].filter(Boolean).join(' ')}</span>
      </div>
      <div className="sv-sync-judgment-buttons">
        <button className="sv-sync-button sv-sync-button--ghost sv-sync-button--small" type="button" onClick={onSeeActivity}>View activity</button>
        {onTryAgain && <button className="sv-sync-button sv-sync-button--try-again sv-sync-button--small" type="button" onClick={onTryAgain}>Try again</button>}
      </div>
    </section>
  );
}

function getSongsInGameText({ failedSongCount, otherSongCount, hasSongsInGame, hasOtherSongsInGame }: FinishedSyncFailureView): string | null {
  if (otherSongCount === 1) return 'The other one is in your game.';
  if (otherSongCount !== null && otherSongCount > 0) return `The other ${String(otherSongCount)} are in your game.`;
  if (failedSongCount === 1 && hasOtherSongsInGame === false) return null;
  return hasSongsInGame ? SONGS_STAY_TEXT : null;
}

function CheckedSyncHead({ syncedCount, needsYouCount, onSeeActivity, onDismiss }: Omit<JudgmentFlashProps, 'failure' | 'onTryAgain'>): ReactElement {
  const isAllSynced = needsYouCount === 0;
  return (
    <section className="sv-sync-panel sv-sync-judgment-panel" role="status">
      <JudgmentText word={getSyncJudgmentWord(needsYouCount)} />
      <div className="sv-sync-judgment-text">
        <b>{isAllSynced ? (syncedCount === 1 ? 'Your song is synced' : `All ${String(syncedCount)} songs synced`) : `${String(syncedCount)} synced · ${String(needsYouCount)} ${needsYouCount === 1 ? 'needs' : 'need'} you`}</b>
        <span className="sv-sync-small sv-sync-muted">{isAllSynced ? 'Lined up with your audio.' : 'They wait below.'}</span>
      </div>
      <button className="sv-sync-button sv-sync-button--ghost sv-sync-button--small" type="button" onClick={onSeeActivity}>View activity</button>
      <button className="sv-sync-button sv-sync-button--ghost sv-sync-button--small" type="button" onClick={onDismiss}>Done</button>
    </section>
  );
}
