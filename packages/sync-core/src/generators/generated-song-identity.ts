import type { PlayerVersion } from '../song-versions/player-version';
import type { GeneratorSongFacts } from './generator-protocol';

/** What Sync needs to know about a library song to notice that a generated song is the same song. */
export interface LibrarySongIdentity {
  librarySongId: string;
  title: string;
  artist: string;
  videoId: string | null;
  /** Set for a version whose steps a player made; leaving it out counts the song as superstep's own. */
  playerVersion?: PlayerVersion;
}

/**
 * One key per song, whoever made it: the song's video (videoId) when known, else the title and the artist. Making the same song
 * again finds the earlier version by this key.
 */
export function getGeneratedSongKey(song: Pick<GeneratorSongFacts, 'title' | 'artist' | 'videoId'>): string {
  if (song.videoId) return `video:${song.videoId}`;
  return `song:${getTitleAndArtistKey(song)}`;
}

/**
 * The library song that is the same song as this generated one: the same video (videoId), or the same title and artist.
 * A library can hold several versions of it; superstep's own counts before a player's.
 */
export function findSameLibrarySong({ song, librarySongs }: { song: Pick<GeneratorSongFacts, 'title' | 'artist' | 'videoId'>; librarySongs: readonly LibrarySongIdentity[] }): LibrarySongIdentity | null {
  const titleAndArtistKey = getTitleAndArtistKey(song);
  const sameVideoSongs = song.videoId ? librarySongs.filter((librarySong) => librarySong.videoId === song.videoId) : [];
  const sameSongs = [...sameVideoSongs, ...librarySongs.filter((librarySong) => getTitleAndArtistKey(librarySong) === titleAndArtistKey)];
  return sameSongs.find((librarySong) => !librarySong.playerVersion) ?? sameSongs[0] ?? null;
}

export function getTitleAndArtistKey(song: { title: string; artist: string }): string {
  return `${getComparableText(song.title)}\n${getComparableText(song.artist)}`;
}

/** "Cheap  Thrills " and "cheap thrills" are the same title. */
function getComparableText(text: string): string {
  return text.normalize('NFKC').toLocaleLowerCase('en-US').replace(/\s+/g, ' ').trim();
}
