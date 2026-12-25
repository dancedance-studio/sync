import type { ReactElement } from 'react';
import { CoverArt } from '../shared/cover-art';
import type { SongDetailsView, SongRemovalView } from '../sync-ui-types';
import { getSongRowTexts, SongVersionLines } from './song-version-text';

const REMOVAL_LIMITS_TEXT = 'Only its folder in the game goes. Your own music file stays.';

export interface RemoveSongQuestionProps {
  details: SongDetailsView;
  /** How it was when the question opened; missing from platforms that don't tell versions apart. */
  removal: SongRemovalView | undefined;
  titleId: string;
  rowId: string;
  explanationId: string;
}

/** Asks before a song is removed, and says which version it is and what stays in the game. */
export function RemoveSongQuestion({ details, removal, titleId, rowId, explanationId }: RemoveSongQuestionProps): ReactElement {
  const { song } = details;
  if (!removal) {
    return (
      <>
        <b id={titleId}>Remove {song.title} from your game?</b>
        <DeletedFolderText id={explanationId} folderPath={details.gameFolderPath} />
      </>
    );
  }
  const hasOtherVersions = removal.otherVersionCount > 0;
  return (
    <>
      <b id={titleId}>{hasOtherVersions ? 'Remove this version of' : 'Remove'} “<bdi>{song.title}</bdi>”{hasOtherVersions ? '?' : ' from your game?'}</b>
      {removal.shouldShowRow && (
        <div id={rowId} className="sv-sync-confirm-song" role="group" aria-label={getSongRowTexts(song).join(', ')}>
          <CoverArt coverArtUrl={song.coverArtUrl} />
          <div className="sv-sync-song-title-block sv-sync-song-title-block--versions">
            <bdi className="sv-sync-song-title">{song.title}</bdi>
            <SongVersionLines row={song} />
          </div>
        </div>
      )}
      {removal.isMakerKnown || hasOtherVersions
        ? <span id={explanationId}>{!removal.isMakerKnown && <>Its folder: <span className="sv-sync-mono">{details.gameFolderPath}</span> · </>}<OtherVersionsText removal={removal} />{REMOVAL_LIMITS_TEXT}</span>
        : <DeletedFolderText id={explanationId} folderPath={details.gameFolderPath} />}
    </>
  );
}

function DeletedFolderText({ id, folderPath }: { id: string; folderPath: string | null }): ReactElement {
  return <span id={id}>Deletes only <span className="sv-sync-mono">{folderPath}</span>. Your audio and other songs stay.</span>;
}

function OtherVersionsText({ removal: { otherVersionCount, otherMakerName } }: { removal: SongRemovalView }): ReactElement | null {
  if (otherVersionCount === 0) return null;
  if (otherVersionCount > 1) return <>The {otherVersionCount} other versions stay in your game. </>;
  if (otherMakerName === null) return <>The other version stays in your game. </>;
  return <>The other one, by <bdi>{otherMakerName}</bdi>, stays in your game. </>;
}
