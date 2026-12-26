import type { LadderStatus } from '@dancedance/sync-core';
import type { ReactElement } from 'react';
import { joinClassNames } from '../shared/class-names';
import type { SongRowView } from '../sync-ui-types';

/** Written as words, and drawn in capitals by the stylesheet, so a screen reader never spells them. */
const LADDER_STATUS_LABELS: Readonly<Record<LadderStatus, string>> = { pending: 'Pending', nominated: 'Nominated', ranked: 'Ranked' };

/** Everything a row says about its song, in full: "Night Drive", "Lumen Park", "by @mika_steps", "calm", "Pending". */
export function getSongRowTexts({ title, artist, version }: SongRowView): string[] {
  const { makerName = null, labelText = null, ladderStatus = null } = version ?? {};
  return [title, artist, makerName === null ? '' : `by ${makerName}`, labelText ?? '', ladderStatus === null ? '' : LADDER_STATUS_LABELS[ladderStatus]].filter(Boolean);
}

/** The song as a button names it, so two versions of one song never have the same button: "Night Drive by @mika_steps, calm". */
export function getSongNameWithVersion({ title, version }: SongRowView): string {
  const songName = version?.makerName ? `${title} by ${version.makerName}` : title;
  return version?.labelText ? `${songName}, ${version.labelText}` : songName;
}

/**
 * Line 2 and 3 of a song: the artist and the maker, then the label and the ladder step. Each name is its own <bdi>, so
 * a Hebrew one never turns the order of the line.
 */
export function SongVersionLines({ row, isReadElsewhere = false }: { row: SongRowView; isReadElsewhere?: boolean }): ReactElement {
  const { makerName = null, isMakerNamed = false, labelText = null, ladderStatus = null } = row.version ?? {};
  return (
    <>
      <span className={joinClassNames('sv-sync-song-by', makerName !== null && 'sv-sync-song-by--maker')} aria-hidden={isReadElsewhere || undefined}>
        {row.artist !== '' && <bdi className="sv-sync-song-by-artist">{row.artist}</bdi>}
        {row.artist !== '' && makerName !== null && <span className="sv-sync-song-by-dot">·</span>}
        {makerName !== null && <span className="sv-sync-song-by-maker">by <bdi className={isMakerNamed ? 'sv-sync-song-maker-name' : undefined}>{makerName}</bdi></span>}
      </span>
      {(labelText !== null || ladderStatus !== null) && (
        <span className="sv-sync-song-tags" aria-hidden={isReadElsewhere || undefined}>
          {labelText !== null && <bdi className="sv-sync-song-tag">{labelText}</bdi>}
          {ladderStatus !== null && <span className={joinClassNames('sv-sync-song-step-tag', `sv-sync-song-step-tag--${ladderStatus}`)}>{LADDER_STATUS_LABELS[ladderStatus]}</span>}
        </span>
      )}
    </>
  );
}
