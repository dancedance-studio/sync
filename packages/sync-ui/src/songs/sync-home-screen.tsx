import { useRef, type ReactElement, type ReactNode } from 'react';
import { SyncFaultBox, type SyncFaultView } from '../faults/sync-fault-box';
import { SyncFaultLine } from '../faults/sync-fault-line';
import { JudgmentFlash, type FinishedSyncFailureView } from '../progress/judgment-flash';
import { SyncProgressBar } from '../progress/sync-progress-bar';
import { ReceptorLoader } from '../shared/receptor-loader';
import { SyncTopBar, type SyncTopBarProps } from '../shell/sync-top-bar';
import { NeedsAudioBanner, type NeedsAudioBannerProps } from '../states/empty-and-error-states';
import type { PartyFolderView, SongDetailsView, SongRowView, SyncPlatform } from '../sync-ui-types';
import { PartyFolderList, type PartyCopyActionRequest } from './party-folder-list';
import { OneRemovalQuestion } from './removal-question-state';
import { SongDetailsDrawer } from './song-details-drawer';
import { SongList } from './song-list';
import type { SongActionRequest } from './song-row';

export interface SyncRunView {
  currentSongNumber: number;
  totalSongCount: number;
  currentStepText: string;
}

export interface FinishedSyncView {
  syncedCount: number;
  needsYouCount: number;
  /** Set when a song couldn't sync (buildFinishedSyncView). */
  failure?: FinishedSyncFailureView | null;
}

export interface SyncHomeScreenProps {
  platform: SyncPlatform;
  topBar: Omit<SyncTopBarProps, 'platform' | 'isSyncing' | 'isSyncNowOff'>;
  /** The sync running now, or null. */
  syncRun: SyncRunView | null;
  /** The sync that just ended, until the player presses Done. */
  finishedSync: FinishedSyncView | null;
  onSeeActivity: () => void;
  onDismissFinishedSync: () => void;
  /**
   * Set from the moment superstep couldn't be read until a sync reads it again, also while one tries: a box then
   * stands in the place of the songs, or one line above the ones an earlier sync found.
   */
  libraryFault?: SyncFaultView | null;
  needsAudioBanner?: NeedsAudioBannerProps | null;
  songs: readonly SongRowView[];
  /** Shown instead of the list when there are no songs, for example EmptyLibraryState. */
  emptyState?: ReactNode;
  selectedSongDetails: SongDetailsView | null;
  onOpenSongDetails: (librarySongId: string) => void;
  onCloseSongDetails: () => void;
  onSongAction: (request: SongActionRequest) => void;
  /** True while Sync reads the songs for the first time: the screen shows only the loader. */
  isLoading?: boolean;
  /** The folders of the party lists the player syncs (buildPartyFolderViews). */
  partyFolders?: readonly PartyFolderView[];
  /** The site's list of the player's party lists (My library › Party lists). */
  partyListsHref?: string;
  /** For "Use library version" on one party list's copy. */
  onPartyCopyAction?: (request: PartyCopyActionRequest) => void;
}

/** Screen 2: the top bar, the sync progress or result, the counters, the song list and the details drawer. */
export function SyncHomeScreen(props: SyncHomeScreenProps): ReactElement {
  const detailsOpenerRef = useRef<HTMLElement | null>(null);
  const isSyncing = props.syncRun !== null;
  const handleOpenDetails = (librarySongId: string): void => {
    if (document.activeElement instanceof HTMLElement) detailsOpenerRef.current = document.activeElement;
    props.onOpenSongDetails(librarySongId);
  };
  const handleCloseDetails = (): void => {
    props.onCloseSongDetails();
    const opener = detailsOpenerRef.current;
    if (opener?.isConnected) opener.focus();
  };
  if (props.isLoading === true) return <SyncLoadingPanel />;
  const { libraryFault } = props;
  const hasSongs = props.songs.length > 0;
  return (
    <OneRemovalQuestion>
      <div className="sv-sync-screen">
        <SyncTopBar {...props.topBar} platform={props.platform} isSyncing={isSyncing && !libraryFault} isSyncNowOff={Boolean(libraryFault)} />
        {libraryFault && !hasSongs && <SyncFaultBox {...libraryFault} isTryingAgain={isSyncing} onTryAgain={props.topBar.onSyncNow} />}
        {libraryFault && hasSongs && <SyncFaultLine reason={libraryFault.reason} isTryingByItself={libraryFault.isTryingByItself} isTryingAgain={isSyncing} onTryAgain={props.topBar.onSyncNow} />}
        {!libraryFault && props.syncRun && <SyncProgressBar platform={props.platform} {...props.syncRun} />}
        {!libraryFault && !isSyncing && props.finishedSync && <JudgmentFlash {...props.finishedSync} onSeeActivity={props.onSeeActivity} onDismiss={props.onDismissFinishedSync} onTryAgain={props.topBar.onSyncNow} />}
        {props.needsAudioBanner && <NeedsAudioBanner {...props.needsAudioBanner} />}
        {props.partyFolders && (hasSongs || !libraryFault) && <PartyFolderList partyFolders={props.partyFolders} partyListsHref={props.partyListsHref} onPartyCopyAction={props.onPartyCopyAction} isSyncing={isSyncing} />}
        {!hasSongs && !libraryFault && props.emptyState}
        {hasSongs && (
          <SongList
            rows={props.songs}
            isSyncing={isSyncing}
            selectedSongId={props.selectedSongDetails?.song.librarySongId ?? null}
            onOpenSongDetails={handleOpenDetails}
            onSongAction={props.onSongAction}
            drawer={props.selectedSongDetails && (
              <>
                {/* On a smaller website page the details slide over the list; a click beside them closes them. */}
                <div className="sv-sync-drawer-scrim" aria-hidden="true" onClick={handleCloseDetails} />
                <SongDetailsDrawer details={props.selectedSongDetails} onClose={handleCloseDetails} onSongAction={props.onSongAction} />
              </>
            )}
          />
        )}
      </div>
    </OneRemovalQuestion>
  );
}

/** Sync is starting: reading the game folder and the library. */
export function SyncLoadingPanel(): ReactElement {
  return (
    <section className="sv-sync-panel sv-sync-loading-panel">
      <ReceptorLoader label="Loading your songs…" />
    </section>
  );
}
