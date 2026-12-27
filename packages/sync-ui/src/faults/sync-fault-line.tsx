import type { ReactElement } from 'react';
import { getSyncFaultJudgmentWord, JudgmentText } from '../progress/judgment-flash';
import { joinClassNames } from '../shared/class-names';
import type { SyncFaultBoxProps } from './sync-fault-box';
import { SyncFaultTryAgainButton } from './sync-fault-try-again';
import { SYNC_FAULT_ADVICE, SYNC_FAULT_TITLES, TRYING_BY_ITSELF_TEXT } from './sync-fault-words';

export type SyncFaultLineProps = Omit<SyncFaultBoxProps, 'hasSongsInGame'>;

/** superstep couldn't be read, but the songs of an earlier sync are on the screen: one line over them. SyncFaultBox is for a screen without songs. */
export function SyncFaultLine({ reason, isTryingByItself = false, isTryingAgain = false, onTryAgain }: SyncFaultLineProps): ReactElement {
  return (
    <section className={joinClassNames('sv-sync-fault-line', `sv-sync-fault-line--${reason}`)} aria-label={SYNC_FAULT_TITLES[reason]}>
      <div className="sv-sync-fault-line-text" role="alert">
        <JudgmentText word={getSyncFaultJudgmentWord(reason)} size="small" />
        <p><b>{SYNC_FAULT_TITLES[reason]}.</b> {[SYNC_FAULT_ADVICE[reason], ...(isTryingByItself ? [TRYING_BY_ITSELF_TEXT] : [])].join(' ')}</p>
      </div>
      <SyncFaultTryAgainButton isTryingAgain={isTryingAgain} isSmall onTryAgain={onTryAgain} />
    </section>
  );
}
