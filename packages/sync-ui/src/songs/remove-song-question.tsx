import { useEffect, useId, useRef, type KeyboardEvent, type ReactElement } from 'react';
import { CoverArt } from '../shared/cover-art';
import type { SongRemovalView, SongRowView } from '../sync-ui-types';
import { getSongRowTexts, SongVersionLines } from './song-version-text';

const REMOVAL_LIMITS_TEXT = 'Only its folder in the game goes. Your own music file stays.';
const REASON_TEXTS: Readonly<Record<NonNullable<SongRemovalView['withdrawal']>, string | null>> = {
  'removed-for-good': 'It’s off the site for good, so you can’t download it again.',
  'hidden': 'The team is looking at it, so you can’t download it right now.',
  'unknown': null,
};

export interface RemoveSongQuestionProps {
  song: SongRowView;
  gameFolderPath: string | null;
  /** How it was when the question opened; missing from platforms that don't tell versions apart. */
  removal: SongRemovalView | undefined;
  onRemove: () => void;
  onCancel: () => void;
}

/** Asks before a song is removed, and says which version it is and what stays in the game. */
export function RemoveSongQuestion({ song, gameFolderPath, removal, onRemove, onCancel }: RemoveSongQuestionProps): ReactElement {
  const questionId = useId();
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  // Not on "Remove": a player who opened the question with Enter and presses it once more must not lose the song.
  useEffect(() => { cancelButtonRef.current?.focus(); }, []);
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    onCancel();
  };
  const [titleId, rowId, explanationId] = [`${questionId}-title`, `${questionId}-row`, `${questionId}-explanation`];
  return (
    <div className="sv-sync-confirm" role="alertdialog" aria-labelledby={titleId} aria-describedby={removal?.shouldShowRow ? `${rowId} ${explanationId}` : explanationId} onKeyDown={handleKeyDown}>
      <b id={titleId}><QuestionTitle title={song.title} removal={removal} /></b>
      {removal?.shouldShowRow && <RemovedSongRow id={rowId} song={song} />}
      <div id={explanationId}>
        {removal
          ? <RemovalExplanation removal={removal} gameFolderPath={gameFolderPath} />
          : <>Deletes only <span className="sv-sync-mono">{gameFolderPath}</span>. Your audio and other songs stay.</>}
      </div>
      <div className="sv-sync-row">
        <button className="sv-sync-button sv-sync-button--danger sv-sync-button--small" type="button" onClick={onRemove}>Remove</button>
        <button ref={cancelButtonRef} className="sv-sync-button sv-sync-button--ghost sv-sync-button--small" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function QuestionTitle({ title, removal }: { title: string; removal: SongRemovalView | undefined }): ReactElement {
  if (!removal) return <>Remove {title} from your game?</>;
  if (removal.otherVersionCount > 0) return <>Remove this version of “<bdi>{title}</bdi>”?</>;
  return <>Remove “<bdi>{title}</bdi>” from your game?</>;
}

function RemovedSongRow({ id, song }: { id: string; song: SongRowView }): ReactElement {
  return (
    <div id={id} className="sv-sync-confirm-song" role="group" aria-label={getSongRowTexts(song).join(', ')}>
      <CoverArt coverArtUrl={song.coverArtUrl} />
      <div className="sv-sync-song-title-block sv-sync-song-title-block--versions">
        <bdi className="sv-sync-song-title">{song.title}</bdi>
        <SongVersionLines row={song} />
      </div>
    </div>
  );
}

function RemovalExplanation({ removal, gameFolderPath }: { removal: SongRemovalView; gameFolderPath: string | null }): ReactElement {
  const reasonText = removal.withdrawal && REASON_TEXTS[removal.withdrawal];
  return (
    <>
      {reasonText && <p>{reasonText}</p>}
      {!removal.isMakerKnown && <p>Its folder: <span className="sv-sync-mono">{gameFolderPath}</span></p>}
      <p><OtherVersionsText removal={removal} />{REMOVAL_LIMITS_TEXT}</p>
    </>
  );
}

function OtherVersionsText({ removal: { otherVersionCount, otherMakerName } }: { removal: SongRemovalView }): ReactElement | null {
  if (otherVersionCount === 0) return null;
  if (otherVersionCount > 1) return <>The {otherVersionCount} other versions stay in your game. </>;
  if (otherMakerName === null) return <>The other version stays in your game. </>;
  return <>The other one, by <bdi>{otherMakerName}</bdi>, stays in your game. </>;
}
