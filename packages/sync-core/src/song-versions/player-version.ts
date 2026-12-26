/** Where a player's version stands on superstep's ladder. */
export type LadderStatus = 'pending' | 'nominated' | 'ranked';

/** A version of a song whose steps a player made, as superstep describes it. superstep's own steps have none. */
export interface PlayerVersion {
  maker: VersionMaker;
  /** The maker's own words for the version, for example "calm". */
  label: string | null;
  /** The site's number for a version without a label, counted over all players of the song. */
  numberOnPage: number | null;
  /** null for a version that is off the site, and for a step this Sync doesn't know. */
  ladderStatus: LadderStatus | null;
}

export interface VersionMaker {
  /** "named", "anonymous", "left", "withheld", or a kind that is newer than this Sync. */
  kind: string;
  /** Ready to stand after "by ", whatever the kind: "@name", "an anonymous player". */
  name: string;
}

/** What superstep says about whose steps a song has. */
export interface SongVersionFields {
  /** The same for every version of one song. Missing in answers from before versions. */
  songPageId?: string;
  /** Missing next to a songPageId: superstep made the steps. */
  playerVersion?: PlayerVersion;
}

const LADDER_STATUSES: readonly LadderStatus[] = ['pending', 'nominated', 'ranked'];
const WITHHELD_KIND = 'withheld';

/** superstep's own words for a version whose maker it doesn't give out. */
export const WITHHELD_VERSION: PlayerVersion = { maker: { kind: WITHHELD_KIND, name: 'another player' }, label: null, numberOnPage: null, ladderStatus: null };

export function isVersionWithheld({ playerVersion }: SongVersionFields): boolean {
  return playerVersion?.maker.kind === WITHHELD_KIND;
}

/** Never throws: these fields only say whose steps they are, so a broken one must not stop a sync. */
export function parseSongVersionFields(song: Readonly<Record<string, unknown>>): SongVersionFields {
  const songPageId = getTextOrNull(song.songPageId);
  const page = songPageId === null ? {} : { songPageId };
  if (song.playerVersion === undefined || song.playerVersion === null) return page;
  const playerVersion = parsePlayerVersionOrNull(song.playerVersion);
  // The page alone would mean superstep's own steps, so a version Sync can't read counts as an answer without either.
  return playerVersion ? { ...page, playerVersion } : {};
}

function parsePlayerVersionOrNull(value: unknown): PlayerVersion | null {
  if (!isRecord(value) || !isRecord(value.maker)) return null;
  const name = getTextOrNull(value.maker.name);
  if (name === null) return null;
  const kind = getTextOrNull(value.maker.kind) ?? '';
  if (kind === WITHHELD_KIND) return { ...WITHHELD_VERSION, maker: { kind, name } };
  return {
    maker: { kind, name },
    label: getTextOrNull(value.label),
    numberOnPage: typeof value.numberOnPage === 'number' && Number.isInteger(value.numberOnPage) && value.numberOnPage > 0 ? value.numberOnPage : null,
    ladderStatus: LADDER_STATUSES.find((ladderStatus) => ladderStatus === value.ladderStatus) ?? null,
  };
}

function getTextOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
