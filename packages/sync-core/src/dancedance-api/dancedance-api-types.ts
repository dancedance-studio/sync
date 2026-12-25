import type { PartyListToSync, LibrarySong } from '../planner/sync-plan-types';
import type { SongVersionFields } from '../song-versions/player-version';

/** A song in the player's library, as GET /api/sync/library describes it. */
export interface LibrarySongDetails extends LibrarySong, SongVersionFields {
  slug: string;
  album: string | null;
  lengthSeconds: number;
  /** Beginner to Challenge; null where the site sent no level. */
  levels: (number | null)[];
  bpm: number | null;
  videoId: string | null;
  /** The video's web address, when the site sends one. */
  videoUrl?: string | null;
  imageKinds: string[];
  hasFingerprint: boolean;
  /** The colour of the player's group on the site (green, pink, cyan, yellow, orange or purple; null: in no group), so
   * Sync draws the group's folder in it. Sites from before group colours leave it out. */
  groupColorKey?: string | null;
}

/** A party list the player syncs, as GET /api/sync/party-lists describes it. */
export interface SyncPartyList extends PartyListToSync {
  slug: string;
  /** When the list ends and its folder goes; null: no end. */
  endsAt: string | null;
  /** Its ready songs, described like library songs; their files come from the same song routes. */
  songs: LibrarySongDetails[];
}

/** The signed-in player as GET /api/sync/me describes them. */
export interface SyncAccount {
  /** Each song made with superstep's generator spends one. */
  tokenBalance: number;
  player: { handle: string; initial: string; avatarColor: string };
}

export interface DeviceCode {
  code: string;
  expiresAt: string;
  /** The app's secret: only it can trade the linked code for a device token. Never shown or logged. */
  pollingId: string;
  pollIntervalSeconds: number;
}

export type DeviceSignInPoll =
  | { status: 'waiting' }
  /** Store the token in the system keychain (Electron safeStorage); it is shown to the app only this once. */
  | { status: 'linked'; deviceToken: string; deviceName: string }
  | { status: 'expired' };

/** The computer this app runs on, as the player sees it on the site before linking. */
export interface DeviceDescription {
  deviceName: string;
  operatingSystem: string;
  appVersion: string;
}

export class SignedOutError extends Error {
  constructor() {
    super('This computer is signed out of superstep. Choose "Sign in" and type the new code on superstep.gg/link.');
    this.name = 'SignedOutError';
  }
}

export class DancedanceApiError extends Error {
  readonly status: number;

  constructor({ status, message }: { status: number; message: string }) {
    super(message);
    this.name = 'DancedanceApiError';
    this.status = status;
  }
}
