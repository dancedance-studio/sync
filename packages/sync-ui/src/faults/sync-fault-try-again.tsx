import type { ReactElement } from 'react';
import { joinClassNames } from '../shared/class-names';
import { FourArrowLoader } from '../shared/four-arrow-loader';

/** "Try again" of the box and the line about superstep. Not disabled while it waits: a player on the keyboard keeps their place for the next try. */
export function SyncFaultTryAgainButton({ isTryingAgain, isSmall = false, onTryAgain }: { isTryingAgain: boolean; isSmall?: boolean; onTryAgain: () => void }): ReactElement {
  return (
    <button className={joinClassNames('sv-sync-button sv-sync-button--ghost', isSmall && 'sv-sync-button--small', isTryingAgain && 'sv-sync-fault-trying')} type="button" aria-disabled={isTryingAgain} onClick={() => { if (!isTryingAgain) onTryAgain(); }}>
      {isTryingAgain ? <><FourArrowLoader size={12} />Trying again…</> : 'Try again'}
    </button>
  );
}
