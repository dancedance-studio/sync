import { getTitleAndArtistKey } from '../generators/generated-song-identity';
import type { InstalledSongsRecord } from '../ownership/installed-songs';
import { getPartyFolders } from '../ownership/party-folders';
import type { KnownSong } from './known-song';

export interface VersionInGame {
  librarySongId: string;
  known: KnownSong | undefined;
}

/** Every version Sync has in the game, each once, however many folders it is in. */
export interface VersionsInGame {
  versionsBySongId: ReadonlyMap<string, VersionInGame>;
  versionsByPageId: ReadonlyMap<string, readonly VersionInGame[]>;
  versionsByName: ReadonlyMap<string, readonly VersionInGame[]>;
}

export function getVersionsInGame(record: InstalledSongsRecord): VersionsInGame {
  const installedSongs = [...getPartyFolders(record).flatMap((partyFolder) => partyFolder.installedSongs), ...record.installedSongs];
  const versionsBySongId = new Map<string, VersionInGame>();
  for (const { librarySongId, known } of installedSongs) versionsBySongId.set(librarySongId, { librarySongId, known: known ?? versionsBySongId.get(librarySongId)?.known });
  const versions = [...versionsBySongId.values()];
  return {
    versionsBySongId,
    versionsByPageId: groupVersions({ versions, getKey: ({ known }) => known?.songPageId ?? null }),
    versionsByName: groupVersions({ versions, getKey: ({ known }) => getNameKeyOrNull(known) }),
  };
}

/**
 * The other versions of this song that are in the game. Without the site's page id on one of the two, the same title
 * and artist count as the same song: a player who sees two alike needs to be told which one a button is for.
 */
export function getOtherVersionsInGame({ librarySongId, song, versionsInGame }: { librarySongId: string; song: KnownSong | undefined; versionsInGame: VersionsInGame }): VersionInGame[] {
  const pageId = song?.songPageId;
  const samePageVersions = pageId === undefined ? [] : (versionsInGame.versionsByPageId.get(pageId) ?? []);
  const sameNameVersions = versionsInGame.versionsByName.get(getNameKeyOrNull(song) ?? '') ?? [];
  const versions = [...samePageVersions, ...sameNameVersions.filter((version) => pageId === undefined || version.known?.songPageId === undefined)];
  return versions.filter((version) => version.librarySongId !== librarySongId);
}

function getNameKeyOrNull(song: KnownSong | undefined): string | null {
  return song?.title === undefined || song.artist === undefined ? null : getTitleAndArtistKey({ title: song.title, artist: song.artist });
}

function groupVersions({ versions, getKey }: { versions: readonly VersionInGame[]; getKey: (version: VersionInGame) => string | null }): Map<string, VersionInGame[]> {
  const versionsByKey = new Map<string, VersionInGame[]>();
  for (const version of versions) {
    const key = getKey(version);
    if (key === null) continue;
    const sameKeyVersions = versionsByKey.get(key);
    if (sameKeyVersions) sameKeyVersions.push(version);
    else versionsByKey.set(key, [version]);
  }
  return versionsByKey;
}
