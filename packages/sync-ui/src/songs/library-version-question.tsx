import { useId, type ReactElement } from 'react';
import { useSafeQuestion } from './safe-question';

export interface LibraryVersionQuestionProps {
  songTitle: string;
  onUseLibraryVersion: () => void;
  onKeepMine: () => void;
}

/** Asks before the library's steps take the place of the player's own, in the normal folder or in one party list. */
export function LibraryVersionQuestion({ songTitle, onUseLibraryVersion, onKeepMine }: LibraryVersionQuestionProps): ReactElement {
  const questionId = useId();
  const { safeButtonRef, handleKeyDown } = useSafeQuestion(onKeepMine);
  const [titleId, explanationId] = [`${questionId}-title`, `${questionId}-explanation`];
  return (
    <div className="sv-sync-confirm" role="alertdialog" aria-labelledby={titleId} aria-describedby={explanationId} onKeyDown={handleKeyDown}>
      <b id={titleId}>Use the library’s steps for “<bdi>{songTitle}</bdi>”?</b>
      <p id={explanationId}>Your own changes go away.</p>
      <div className="sv-sync-row">
        <button className="sv-sync-button sv-sync-button--danger sv-sync-button--small" type="button" onClick={onUseLibraryVersion}>Use library version</button>
        <button ref={safeButtonRef} className="sv-sync-button sv-sync-button--ghost sv-sync-button--small" type="button" onClick={onKeepMine}>Keep mine</button>
      </div>
    </div>
  );
}
