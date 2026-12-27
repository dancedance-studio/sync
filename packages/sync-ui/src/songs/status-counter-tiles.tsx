import type { ReactElement } from 'react';
import { Icon } from '../icons/icon';
import { joinClassNames } from '../shared/class-names';
import { COUNTED_SONG_STATUSES, getStatusToneClassName, SONG_STATUS_DISPLAYS } from '../status/song-status';
import type { SongRowStatus } from '../sync-ui-types';

export interface StatusCounterTilesProps {
  countsByStatus: ReadonlyMap<SongRowStatus, number>;
  selectedStatus: SongRowStatus | null;
  onSelectStatus: (status: SongRowStatus | null) => void;
}

/**
 * One counter per status; pressing one shows only those songs, pressing it again shows all. A chosen "Couldn’t sync" stays
 * at 0, so the player can still leave it.
 */
export function StatusCounterTiles({ countsByStatus, selectedStatus, onSelectStatus }: StatusCounterTilesProps): ReactElement {
  const shownStatuses = COUNTED_SONG_STATUSES.filter((status) => status !== 'could-not-sync' || countsByStatus.has(status) || status === selectedStatus);
  return (
    <div className="sv-sync-counter-tiles" role="group" aria-label="Filter by status">
      {shownStatuses.map((status) => {
        const isSelected = status === selectedStatus;
        const display = SONG_STATUS_DISPLAYS[status];
        return (
          <button key={status} className={joinClassNames('sv-sync-counter-tile', getStatusToneClassName(status))} type="button" aria-pressed={isSelected} onClick={() => { onSelectStatus(isSelected ? null : status); }}>
            <span className="sv-sync-counter-number">{countsByStatus.get(status) ?? 0}</span>
            <span className="sv-sync-counter-label">
              <Icon name={display.iconName} size={14} strokeWidth={2.4} />
              {display.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
