import { useId, useRef, useState, type ReactElement } from 'react';
import { Icon } from '../icons/icon';
import { SONG_ACTION_LABELS } from '../status/song-status';
import type { PartyFolderView, SongAction } from '../sync-ui-types';
import { LibraryVersionQuestion } from './library-version-question';
import { OneRemovalQuestion, useRemovalQuestion } from './removal-question-state';

/** The player's answer about one copy in one list; it says nothing about the song's copies anywhere else. */
export interface PartyCopyActionRequest {
  partyListId: string;
  librarySongId: string;
  action: Extract<SongAction, 'replace-with-dancedance' | 'keep-mine'>;
}

export interface PartyFolderListProps {
  partyFolders: readonly PartyFolderView[];
  /** The site's list of the player's party lists (My library › Party lists). */
  partyListsHref?: string;
  /** For "Use library version" on a copy with the player's own steps; without it the list only says that it keeps them. */
  onPartyCopyAction?: (request: PartyCopyActionRequest) => void;
  /** While a sync runs there is nothing to choose, as on the songs' rows. */
  isSyncing?: boolean;
}

/** The party lists' folders on the Songs screen: copies, so these songs may be in the list below as well. */
export function PartyFolderList({ partyFolders, partyListsHref, onPartyCopyAction, isSyncing = false }: PartyFolderListProps): ReactElement | null {
  if (partyFolders.length === 0) return null;
  return (
    <OneRemovalQuestion>
      <section className="sv-sync-panel sv-sync-party-folders" aria-labelledby="sv-sync-party-folders-title">
        <div className="sv-sync-party-folders-top">
          <h2 id="sv-sync-party-folders-title" className="sv-sync-heading-2 sv-sync-heading-2--small">Party lists</h2>
          <span className="sv-sync-small sv-sync-muted">Each list is a folder of copies, whatever your folder layout.</span>
          {partyListsHref !== undefined && <a className="sv-sync-small sv-sync-link sv-sync-party-folders-link" href={partyListsHref}>See your party lists</a>}
        </div>
        <ul className="sv-sync-party-folder-rows">
          {partyFolders.map((partyFolder) => (
            <li key={partyFolder.partyListId} className="sv-sync-party-folder-row">
              <Icon name="folder" size={16} />
              <span className="sv-sync-party-folder-name">
                <b className="sv-sync-strong" dir="auto">{partyFolder.listName}</b>
                <span className="sv-sync-small sv-sync-muted">{partyFolder.folderText}</span>
              </span>
              <span className="sv-sync-party-folder-meta">
                <span className="sv-sync-small sv-sync-text">
                  {partyFolder.isLeaving ? 'The list is gone · removing its folder' : partyFolder.songCountText}
                  {!partyFolder.isLeaving && partyFolder.needsYouText !== null && <span className="sv-sync-party-folder-needs-you"> · {partyFolder.needsYouText}</span>}
                </span>
                {partyFolder.endsText !== null && <span className="sv-sync-party-folder-ends">{partyFolder.endsText}</span>}
              </span>
              <OwnStepsLine songs={partyFolder.songsWithOwnSteps ?? []} listName={partyFolder.listName} onSongAction={onPartyCopyAction && !isSyncing ? (request) => { onPartyCopyAction({ partyListId: partyFolder.partyListId, ...request }); } : null} />
            </li>
          ))}
        </ul>
      </section>
    </OneRemovalQuestion>
  );
}

interface OwnStepsLineProps {
  songs: readonly { librarySongId: string; title: string }[];
  listName: string;
  /** null while there is nothing to choose. */
  onSongAction: ((request: Omit<PartyCopyActionRequest, 'partyListId'>) => void) | null;
}

/** Says that a list keeps the player's own steps. For one song its button stands in the line, for more behind "View them". */
function OwnStepsLine({ songs, listName, onSongAction }: OwnStepsLineProps): ReactElement | null {
  const [isOpen, setIsOpen] = useState(false);
  const songListId = useId();
  const [onlySong] = songs;
  if (!onlySong) return null;
  if (songs.length === 1) {
    return (
      <div className="sv-sync-own-steps">
        <Icon name="pencil" size={15} />
        <span className="sv-sync-own-steps-text"><b><bdi>{onlySong.title}</bdi></b> keeps your own steps, also when the library has newer ones.</span>
        {onSongAction && <LibraryVersionChoice key={onlySong.librarySongId} song={onlySong} listName={listName} onSongAction={onSongAction} />}
      </div>
    );
  }
  return (
    <div className="sv-sync-own-steps">
      <Icon name="pencil" size={15} />
      <span className="sv-sync-own-steps-text"><b>{songs.length} songs</b> keep your own steps, also when the library has newer ones.</span>
      <button className="sv-sync-link-button sv-sync-link-button--small" type="button" aria-expanded={isOpen} aria-controls={songListId} onClick={() => { setIsOpen(!isOpen); }}>{isOpen ? 'Hide them' : 'View them'}</button>
      {isOpen && (
        <ul id={songListId} className="sv-sync-own-steps-songs">
          {songs.map((song) => (
            <li key={song.librarySongId}>
              <bdi>{song.title}</bdi>
              {onSongAction && <LibraryVersionChoice song={song} listName={listName} onSongAction={onSongAction} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function LibraryVersionChoice({ song: { librarySongId, title }, listName, onSongAction }: { song: { librarySongId: string; title: string }; listName: string; onSongAction: NonNullable<OwnStepsLineProps['onSongAction']> }): ReactElement {
  const question = useRemovalQuestion();
  const askButtonRef = useRef<HTMLButtonElement>(null);
  const answer = (action: PartyCopyActionRequest['action']): void => {
    question.close();
    askButtonRef.current?.focus();
    onSongAction({ librarySongId, action });
  };
  return (
    <>
      <button ref={askButtonRef} className="sv-sync-link-button sv-sync-link-button--small" type="button" aria-label={`${SONG_ACTION_LABELS['replace-with-dancedance']}, ${title}, ${listName}`} onClick={() => { question.open(undefined); }}>{SONG_ACTION_LABELS['replace-with-dancedance']}</button>
      {question.isOpen && <LibraryVersionQuestion songTitle={title} onUseLibraryVersion={() => { answer('replace-with-dancedance'); }} onKeepMine={() => { answer('keep-mine'); }} />}
    </>
  );
}
