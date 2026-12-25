import type { AddonSongFacts } from '../addons/addon-protocol';
import type { AudioFingerprint } from '../audio-matching/audio-match';
import { ENVELOPE_RATE_HERTZ } from '../audio-matching/onset-envelope';
import { PARTY_FOLDER_PREFIX } from '../layout/party-folder-names';
import { LINK_JOB_WAIT_MILLISECONDS, parseLinkJobOrNull, parseLinkJobState, type LinkJob, type LinkJobAnswer, type LinkJobAudio, type LinkJobDelivery, type LinkJobsApi, type LinkJobState, type SyncPresence } from '../link-jobs/link-job-protocol';
import type { FileUploadHttpClient, HttpClient, HttpRequest, HttpResponse } from '../network/http-client';
import { parseSongVersionFields } from '../song-versions/player-version';
import type { SongFiles, LibraryFiles } from '../writing/song-writer';
import type { ComputerSongReport } from './computer-songs';
import { SignedOutError, DancedanceApiError, type DeviceCode, type DeviceDescription, type DeviceSignInPoll, type SyncAccount, type SyncPartyList, type LibrarySongDetails } from './dancedance-api-types';

const TIMEOUT_MILLISECONDS = 30_000;
// The site answers the long poll within LINK_JOB_WAIT_MILLISECONDS; the margin covers a slow network on the way back.
const NEXT_LINK_JOB_MARGIN_MILLISECONDS = 10_000;
// 30 MB over a slow upload, well inside the site's 10 minutes for the audio to arrive.
const LINK_AUDIO_UPLOAD_TIMEOUT_MILLISECONDS = 5 * 60_000;
const MAX_JSON_BYTES = 4 * 1024 * 1024;
const MAX_SSC_BYTES = 4 * 1024 * 1024;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_FINGERPRINT_BYTES = 16 * 1024 * 1024;
const BYTES_PER_FLOAT = 4;
/** Every superstep song has these; used when the library hasn't been read in this session yet. */
const DEFAULT_IMAGE_KINDS = ['banner', 'background', 'jacket'];

/**
 * The superstep API as Sync uses it. The desktop app passes its device token; the website passes none and its
 * HttpClient sends the player's session cookie instead. Link jobs are the app's only: it alone uploads files, through
 * fileUploadClient.
 */
export class DancedanceClient implements LibraryFiles, LinkJobsApi {
  private readonly httpClient: HttpClient;
  private readonly fileUploadClient: FileUploadHttpClient | null;
  private readonly siteApiUrl: string;
  private readonly apiUrl: string;
  private readonly deviceToken: string | null;
  private readonly imageKindsBySongId = new Map<string, string[]>();

  constructor({ httpClient, fileUploadClient = null, siteUrl, deviceToken }: { httpClient: HttpClient; fileUploadClient?: FileUploadHttpClient | null; siteUrl: string; deviceToken: string | null }) {
    this.httpClient = httpClient;
    this.fileUploadClient = fileUploadClient;
    this.siteApiUrl = `${siteUrl.replace(/\/+$/, '')}/api`;
    this.apiUrl = `${this.siteApiUrl}/sync`;
    this.deviceToken = deviceToken;
  }

  async fetchLibrary(): Promise<LibrarySongDetails[]> {
    const response = await this.httpClient.requestJson(this.buildRequest({ path: '/library', maxResponseBytes: MAX_JSON_BYTES }));
    assertOk(response);
    if (!Array.isArray(response.body)) throw new DancedanceApiError({ status: response.status, message: 'superstep sent a song list Sync can’t read. Update Sync to the latest version.' });
    const songs = response.body.map((song) => parseLibrarySong(song));
    for (const song of songs) this.imageKindsBySongId.set(song.librarySongId, song.imageKinds);
    return songs;
  }

  /**
   * The party lists the player syncs, each with its ready songs. null from a site without party lists: it answers 404,
   * or its web page instead of JSON.
   */
  async fetchPartyLists(): Promise<SyncPartyList[] | null> {
    const response = await this.httpClient.requestText(this.buildRequest({ path: '/party-lists', maxResponseBytes: MAX_JSON_BYTES }));
    if (response.status === 404) return null;
    assertOk(response);
    const body = parseJsonOrNull(response.body);
    if (body === null) return null;
    const partyLists = asRecord(body).partyLists;
    if (!Array.isArray(partyLists)) throw new DancedanceApiError({ status: response.status, message: 'superstep sent party lists Sync can’t read. Update Sync to the latest version.' });
    const parsedLists = partyLists.map((partyList) => parsePartyList(partyList));
    for (const song of parsedLists.flatMap((partyList) => partyList.songs)) this.imageKindsBySongId.set(song.librarySongId, song.imageKinds);
    return parsedLists;
  }

  /**
   * The versions superstep's team removed: Sync forgets who made them. null from a site without this list: it answers
   * 404, or its web page instead of JSON.
   */
  async fetchRemovedSongIds(): Promise<string[] | null> {
    const response = await this.httpClient.requestText(this.buildRequest({ path: '/library/removed', maxResponseBytes: MAX_JSON_BYTES }));
    if (response.status === 404) return null;
    assertOk(response);
    const body = parseJsonOrNull(response.body);
    if (typeof body !== 'object' || body === null || !('songIds' in body) || !Array.isArray(body.songIds)) return null;
    return body.songIds.filter((songId): songId is string => typeof songId === 'string');
  }

  /**
   * Adds a song that is already in superstep to the player's library (free, and fine to repeat), for example the one
   * superstep's generator said it already has. The next sync installs it.
   */
  async addToLibrary(librarySongId: string): Promise<void> {
    const response = await this.httpClient.requestJson(this.buildRequest({ path: `/library/${encodeURIComponent(librarySongId)}`, method: 'POST', maxResponseBytes: MAX_JSON_BYTES }));
    assertOk(response);
  }

  /** The signed-in player and their token balance. */
  async fetchAccount(): Promise<SyncAccount> {
    const response = await this.httpClient.requestJson(this.buildRequest({ path: '/me', maxResponseBytes: MAX_JSON_BYTES }));
    assertOk(response);
    const body = asRecord(response.body);
    const player = asRecord(body.player);
    if (typeof body.tokenBalance !== 'number' || !Number.isInteger(body.tokenBalance) || body.tokenBalance < 0) throw new DancedanceApiError({ status: response.status, message: 'superstep sent a token balance Sync can’t read. Update Sync to the latest version.' });
    return { tokenBalance: body.tokenBalance, player: { handle: getString(player.handle), initial: getString(player.initial), avatarColor: getString(player.avatarColor) } };
  }

  /** The files of the song's current steps; if they changed since the library was read, the next sync updates the song. */
  async fetchSongFiles({ librarySongId }: { librarySongId: string; chartVersion: string }): Promise<SongFiles> {
    const songPath = `/songs/${encodeURIComponent(librarySongId)}`;
    const sscResponse = await this.httpClient.requestText(this.buildRequest({ path: `${songPath}/ssc`, maxResponseBytes: MAX_SSC_BYTES }));
    assertOk(sscResponse);
    const imageKinds = this.imageKindsBySongId.get(librarySongId) ?? DEFAULT_IMAGE_KINDS;
    const images = await Promise.all(imageKinds.map(async (kind) => ({ fileName: `${kind}.png`, bytes: await this.fetchImage({ songPath, kind }) })));
    return { sscText: sscResponse.body, images };
  }

  async fetchFingerprint(librarySongId: string): Promise<AudioFingerprint> {
    const response = await this.httpClient.requestBytes(this.buildRequest({ path: `/songs/${encodeURIComponent(librarySongId)}/fingerprint`, maxResponseBytes: MAX_FINGERPRINT_BYTES }));
    assertOk(response);
    return { envelope: readLittleEndianFloats(response.body), rateHertz: ENVELOPE_RATE_HERTZ };
  }

  /** For the phone status view on the site. Only the app reports; the website never calls this. */
  async reportSeen({ songCountsByStatus, gameName }: { songCountsByStatus: Readonly<Record<string, number>>; gameName: string | null }): Promise<void> {
    const response = await this.httpClient.requestJson(this.buildRequest({ path: '/devices/me/seen', method: 'POST', jsonBody: { songCountsByStatus, gameName: gameName ?? undefined }, maxResponseBytes: MAX_JSON_BYTES }));
    assertOk(response);
  }

  /** The songs generators made on this computer, for My songs on the site. Only the app reports, with its device token. */
  async reportComputerSongs(songs: readonly ComputerSongReport[]): Promise<void> {
    const request = this.buildRequest({ path: '', method: 'POST', jsonBody: { songs }, maxResponseBytes: MAX_JSON_BYTES });
    const response = await this.httpClient.requestJson({ ...request, url: `${this.siteApiUrl}/computer-songs` });
    assertOk(response);
  }

  /** This computer is online, with the link addons that are on. Only the app reports. */
  async reportPresence(presence: SyncPresence): Promise<void> {
    const response = await this.httpClient.requestText(this.buildRequest({ path: '/presence', method: 'POST', jsonBody: presence, maxResponseBytes: MAX_JSON_BYTES }));
    assertOk(readJsonAnswer(response));
  }

  /** Waits on the site for the next link job, up to LINK_JOB_WAIT_MILLISECONDS; null when none came. */
  async fetchNextLinkJob(): Promise<LinkJob | null> {
    const request = this.buildRequest({ path: `/link-jobs/next?waitMs=${String(LINK_JOB_WAIT_MILLISECONDS)}`, maxResponseBytes: MAX_JSON_BYTES });
    const response = await this.httpClient.requestJson({ ...request, timeoutMilliseconds: LINK_JOB_WAIT_MILLISECONDS + NEXT_LINK_JOB_MARGIN_MILLISECONDS });
    if (response.status === 204) return null;
    assertOk(response);
    return parseLinkJobOrNull(response.body);
  }

  /** Whether the job is still open. A job the site no longer knows has ended. */
  async fetchLinkJobState(jobId: string): Promise<LinkJobState> {
    const response = await this.httpClient.requestJson(this.buildRequest({ path: buildLinkJobPath(jobId), maxResponseBytes: MAX_JSON_BYTES }));
    if (response.status === 404 || response.status === 410) return 'expired';
    assertOk(response);
    return parseLinkJobState(response.body);
  }

  async answerLinkJob({ jobId, answer }: { jobId: string; answer: LinkJobAnswer }): Promise<LinkJobDelivery> {
    const response = await this.httpClient.requestText(this.buildRequest({ path: `${buildLinkJobPath(jobId)}/answer`, method: 'POST', jsonBody: answer, maxResponseBytes: MAX_JSON_BYTES }));
    return getLinkJobDelivery(readJsonAnswer(response));
  }

  /** The link song's audio as the whole body: the only file Sync ever sends the site. */
  async uploadLinkJobAudio({ jobId, audio }: { jobId: string; audio: LinkJobAudio }): Promise<LinkJobDelivery> {
    if (!this.fileUploadClient) throw new Error('This Sync can’t send files. Use the superstep Sync app on your computer.');
    const { url, headers } = this.buildRequest({ path: `${buildLinkJobPath(jobId)}/audio`, maxResponseBytes: MAX_JSON_BYTES });
    const response = await this.fileUploadClient.requestTextWithFileBody({ url, method: 'PUT', headers, sourceId: audio.sourceId, contentType: audio.contentType, timeoutMilliseconds: LINK_AUDIO_UPLOAD_TIMEOUT_MILLISECONDS, maxResponseBytes: MAX_JSON_BYTES });
    return getLinkJobDelivery(readJsonAnswer(response));
  }

  private async fetchImage({ songPath, kind }: { songPath: string; kind: string }): Promise<Uint8Array> {
    const response = await this.httpClient.requestBytes(this.buildRequest({ path: `${songPath}/images/${encodeURIComponent(kind)}`, maxResponseBytes: MAX_IMAGE_BYTES }));
    assertOk(response);
    return response.body;
  }

  private buildRequest({ path, method = 'GET', jsonBody, maxResponseBytes }: { path: string; method?: 'GET' | 'POST'; jsonBody?: unknown; maxResponseBytes: number }): HttpRequest {
    const headers = this.deviceToken ? { Authorization: `Bearer ${this.deviceToken}` } : undefined;
    return { url: `${this.apiUrl}${path}`, method, headers, jsonBody, timeoutMilliseconds: TIMEOUT_MILLISECONDS, maxResponseBytes };
  }
}

/** Step 1 of signing the app in: get a code to show. Needs no account. */
export async function startDeviceSignIn({ httpClient, siteUrl, device }: { httpClient: HttpClient; siteUrl: string; device: DeviceDescription }): Promise<DeviceCode> {
  const response = await httpClient.requestJson({ url: `${siteUrl.replace(/\/+$/, '')}/api/sync/device-codes`, method: 'POST', jsonBody: device, timeoutMilliseconds: TIMEOUT_MILLISECONDS, maxResponseBytes: MAX_JSON_BYTES });
  assertOk(response);
  const body = asRecord(response.body);
  return { code: getString(body.code), expiresAt: getString(body.expiresAt), pollingId: getString(body.pollingId), pollIntervalSeconds: typeof body.pollIntervalSeconds === 'number' ? body.pollIntervalSeconds : 3 };
}

/** Step 2, every pollIntervalSeconds: has the player typed the code yet? */
export async function pollDeviceSignIn({ httpClient, siteUrl, pollingId }: { httpClient: HttpClient; siteUrl: string; pollingId: string }): Promise<DeviceSignInPoll> {
  const response = await httpClient.requestJson({ url: `${siteUrl.replace(/\/+$/, '')}/api/sync/device-codes/poll`, method: 'POST', jsonBody: { pollingId }, timeoutMilliseconds: TIMEOUT_MILLISECONDS, maxResponseBytes: MAX_JSON_BYTES });
  if (response.status === 202 || response.status === 429) return { status: 'waiting' };
  if (response.status === 410) return { status: 'expired' };
  assertOk(response);
  const body = asRecord(response.body);
  return { status: 'linked', deviceToken: getString(body.deviceToken), deviceName: getString(asRecord(body.device).name) };
}

/** Exactly the facts an addon may see (docs/addons.md). */
export function buildAddonSongFacts(song: Pick<LibrarySongDetails, 'title' | 'artist' | 'album' | 'genre' | 'lengthSeconds' | 'videoId' | 'videoUrl'>): AddonSongFacts {
  return {
    title: song.title,
    artist: song.artist,
    album: song.album,
    genre: song.genre,
    lengthSeconds: song.lengthSeconds,
    videoId: song.videoId,
    videoUrl: song.videoId ? (song.videoUrl ?? null) : null,
  };
}

function assertOk(response: HttpResponse<unknown>): void {
  if (response.status === 401) throw new SignedOutError();
  if (response.status >= 200 && response.status < 300) return;
  const message = getErrorSentenceOrNull(response.body);
  throw new DancedanceApiError({ status: response.status, message: message ?? `superstep answered with an error (${String(response.status)}). Try again in a minute.` });
}

function buildLinkJobPath(jobId: string): string {
  return `/link-jobs/${encodeURIComponent(jobId)}`;
}

/** 410: the job ended before the answer or the audio came, and the site keeps none of it. */
function getLinkJobDelivery(response: HttpResponse<unknown>): LinkJobDelivery {
  if (response.status === 410) return 'late';
  assertOk(response);
  return 'delivered';
}

/** For routes where only the status matters: an answer that isn't JSON doesn't make them fail. */
function readJsonAnswer(response: HttpResponse<string>): HttpResponse<unknown> {
  return { status: response.status, body: parseJsonOrNull(response.body) };
}

/** The site's own sentence, sent as `error` (newer routes) or `message`. */
function getErrorSentenceOrNull(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const record = body as Record<string, unknown>;
  const sentence = typeof record.error === 'string' ? record.error : typeof record.message === 'string' ? record.message : '';
  return sentence.trim() === '' ? null : sentence.trim();
}

function parseLibrarySong(value: unknown): LibrarySongDetails {
  const song = asRecord(value);
  return {
    librarySongId: getString(song.librarySongId),
    slug: getString(song.slug),
    title: getString(song.title),
    artist: getString(song.artist),
    titleTransliteration: typeof song.titleTransliteration === 'string' ? song.titleTransliteration : null,
    artistTransliteration: typeof song.artistTransliteration === 'string' ? song.artistTransliteration : null,
    album: typeof song.album === 'string' ? song.album : null,
    genre: typeof song.genre === 'string' ? song.genre : null,
    groupFolderName: typeof song.groupFolderName === 'string' && song.groupFolderName.trim() !== '' ? song.groupFolderName : null,
    lengthSeconds: typeof song.lengthSeconds === 'number' ? song.lengthSeconds : 0,
    levels: Array.isArray(song.levels) ? song.levels.slice(0, 5).map((level) => (typeof level === 'number' && level > 0 ? level : null)) : [],
    bpm: typeof song.bpm === 'number' && song.bpm > 0 ? song.bpm : null,
    videoId: typeof song.videoId === 'string' ? song.videoId : null,
    videoUrl: typeof song.videoUrl === 'string' ? song.videoUrl : null,
    chartVersion: getString(song.chartVersion),
    imageKinds: Array.isArray(song.imageKinds) ? song.imageKinds.filter((kind): kind is string => typeof kind === 'string' && /^[a-z]+$/.test(kind)) : [],
    hasFingerprint: song.hasFingerprint === true,
    groupColorKey: typeof song.groupColorKey === 'string' && song.groupColorKey.trim() !== '' ? song.groupColorKey : null,
    ...(isHiddenMark(song.hidden) ? { hidden: { message: typeof song.hidden.message === 'string' ? song.hidden.message.trim() : '' } } : {}),
    ...parseSongVersionFields(song),
  };
}

/** Any mark counts, also one whose sentence is missing: the song's files are gone either way. */
function isHiddenMark(value: unknown): value is { message?: unknown } {
  return typeof value === 'object' && value !== null;
}

function parsePartyList(value: unknown): SyncPartyList {
  const partyList = asRecord(value);
  const name = getString(partyList.name);
  return {
    partyListId: getString(partyList.id),
    slug: getString(partyList.slug),
    name,
    gameFolderName: typeof partyList.gameFolderName === 'string' && partyList.gameFolderName.trim() !== '' ? partyList.gameFolderName : `${PARTY_FOLDER_PREFIX}${name}`,
    endsAt: typeof partyList.endsAt === 'string' ? partyList.endsAt : null,
    songs: Array.isArray(partyList.songs) ? partyList.songs.map((song) => parseLibrarySong(song)) : [],
  };
}

function parseJsonOrNull(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function readLittleEndianFloats(bytes: Uint8Array): Float32Array {
  if (bytes.byteLength % BYTES_PER_FLOAT !== 0) throw new DancedanceApiError({ status: 200, message: 'The song’s fingerprint arrived broken. Sync again.' });
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return Float32Array.from({ length: bytes.byteLength / BYTES_PER_FLOAT }, (_, index) => view.getFloat32(index * BYTES_PER_FLOAT, true));
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new DancedanceApiError({ status: 200, message: 'superstep sent an answer Sync can’t read. Update Sync to the latest version.' });
  return value as Record<string, unknown>;
}

function getString(value: unknown): string {
  if (typeof value !== 'string') throw new DancedanceApiError({ status: 200, message: 'superstep sent an answer Sync can’t read. Update Sync to the latest version.' });
  return value;
}
