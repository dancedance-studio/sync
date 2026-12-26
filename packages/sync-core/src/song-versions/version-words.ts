import type { KnownSong } from './known-song';
import type { LadderStatus } from './player-version';
import { getOtherVersionsInGame, type VersionsInGame } from './versions-in-game';

const SUPERSTEP_MAKER_NAME = 'superstep';

/** What a song's row says about whose steps it has. */
export interface SongVersionWords {
  /** Stands after "by "; null when nobody is named. */
  makerName: string | null;
  /** True for a name ("@name", superstep), false for words such as "an anonymous player". */
  isMakerNamed: boolean;
  /** The maker's label, or the site's number for a version without one, for example "#2". */
  labelText: string | null;
  ladderStatus: LadderStatus | null;
}

const NO_WORDS: SongVersionWords = { makerName: null, isMakerNamed: false, labelText: null, ladderStatus: null };

/**
 * A player's version always names its maker. superstep's own names superstep only while another version of the song is
 * in the game, since only then can the two be mixed up. When Sync doesn't know whose steps they are, it names nobody.
 */
export function getSongVersionWords({ librarySongId, song, versionsInGame }: { librarySongId: string; song: KnownSong | undefined; versionsInGame: VersionsInGame }): SongVersionWords {
  if (song?.playerVersion) {
    const { maker, label, numberOnPage, ladderStatus } = song.playerVersion;
    return { makerName: maker.name, isMakerNamed: maker.kind === 'named', labelText: label ?? (numberOnPage === null ? null : `#${String(numberOnPage)}`), ladderStatus };
  }
  if (song?.songPageId === undefined || getOtherVersionsInGame({ librarySongId, song, versionsInGame }).length === 0) return NO_WORDS;
  return { ...NO_WORDS, makerName: SUPERSTEP_MAKER_NAME, isMakerNamed: true };
}
