import type { SyncFaultReason } from '@dancedance/sync-core';
import type { ReactElement } from 'react';
import { getSyncFaultJudgmentWord, JudgmentText } from '../progress/judgment-flash';
import { joinClassNames } from '../shared/class-names';
import { FourArrowLoader } from '../shared/four-arrow-loader';
import { SONGS_STAY_TEXT, SYNC_FAULT_ADVICE, SYNC_FAULT_TITLES, TRYING_BY_ITSELF_TEXT } from './sync-fault-words';

export interface SyncFaultView {
  reason: SyncFaultReason;
  /** Whether Sync put at least one song in the game: only then is there one that stays. */
  hasSongsInGame: boolean;
  /** True where Sync tries again in the background; leave it out on the website, which doesn't. */
  isTryingByItself?: boolean;
}

export interface SyncFaultBoxProps extends SyncFaultView {
  /** True while a sync runs, whoever started it: the button then says so and the box stays as it is. */
  isTryingAgain?: boolean;
  onTryAgain: () => void;
}

/** superstep couldn't be read: this box takes the place of the songs, or stands above the ones from an earlier sync. */
export function SyncFaultBox({ reason, hasSongsInGame, isTryingByItself = false, isTryingAgain = false, onTryAgain }: SyncFaultBoxProps): ReactElement {
  return (
    <section className="sv-sync-fault-box" aria-label={SYNC_FAULT_TITLES[reason]}>
      <div className="sv-sync-fault-text" role="alert">
        <JudgmentText word={getSyncFaultJudgmentWord(reason)} size="medium" />
        <strong>{SYNC_FAULT_TITLES[reason]}</strong>
        <p>{hasSongsInGame && `${SONGS_STAY_TEXT} `}{SYNC_FAULT_ADVICE[reason]}</p>
        {isTryingByItself && <p>{TRYING_BY_ITSELF_TEXT}</p>}
      </div>
      {/* Not disabled while it waits: a player on the keyboard keeps their place for the next try. */}
      <button className={joinClassNames('sv-sync-button sv-sync-button--ghost', isTryingAgain && 'sv-sync-fault-trying')} type="button" aria-disabled={isTryingAgain} onClick={() => { if (!isTryingAgain) onTryAgain(); }}>
        {isTryingAgain ? <><FourArrowLoader size={12} />Trying again…</> : 'Try again'}
      </button>
    </section>
  );
}
