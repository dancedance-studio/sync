import { isVersionWithheld, type SongVersionFields } from './player-version';

/**
 * What superstep's team did with a version it gives no maker for: took it off the site for good, or hid it while they
 * look at it. "unknown" when superstep doesn't say which.
 */
export type VersionWithdrawal = 'removed-for-good' | 'hidden' | 'unknown';

/** The site's answer about the versions the team hid or removed. */
export interface WithdrawnSongIds {
  /** Every hidden or removed version. */
  songIds: readonly string[];
  /** The ones of them that never come back; missing from a site that doesn't tell the two apart. */
  removedForGoodSongIds?: readonly string[];
}

export function parseWithdrawnSongIdsOrNull(body: unknown): WithdrawnSongIds | null {
  if (typeof body !== 'object' || body === null || !('songIds' in body) || !Array.isArray(body.songIds)) return null;
  const songIds = body.songIds.filter(isText);
  // One unreadable id could be a removed version that would then pass for a hidden one, so the whole field counts as missing.
  if (!('removedForGoodSongIds' in body) || !Array.isArray(body.removedForGoodSongIds) || !body.removedForGoodSongIds.every(isText)) return { songIds };
  return { songIds, removedForGoodSongIds: body.removedForGoodSongIds };
}

/** Also counts songs that came without their maker: a party song can be missing from the site's own list. */
export function buildWithdrawalsBySongId({ withdrawnSongIds, sentSongs }: { withdrawnSongIds: WithdrawnSongIds | null; sentSongs: readonly (SongVersionFields & { librarySongId: string })[] }): Map<string, VersionWithdrawal> {
  const { songIds = [], removedForGoodSongIds } = withdrawnSongIds ?? {};
  const listedWithdrawal: VersionWithdrawal = removedForGoodSongIds ? 'hidden' : 'unknown';
  return new Map<string, VersionWithdrawal>([
    ...sentSongs.filter(isVersionWithheld).map((song) => [song.librarySongId, 'unknown'] as const),
    ...songIds.map((songId) => [songId, listedWithdrawal] as const),
    ...(removedForGoodSongIds ?? []).map((songId) => [songId, 'removed-for-good'] as const),
  ]);
}

function isText(value: unknown): value is string {
  return typeof value === 'string';
}
