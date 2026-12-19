import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import {
  buildLinkFindResults,
  buildNameFindResult,
  buildNotFoundAnswer,
  buildSongSearchFoundChoices,
  buildSongSearchNotFoundAnswer,
  buildSyncPresence,
  findLinkAddon,
  getNameFindAddons,
  getPresenceAddonsKey,
  HttpRequestError,
  isLinkJobExpired,
  MAX_SONG_SOURCE_WAIT_SECONDS,
  SignedOutError,
  DancedanceApiError,
  withLinkSongSource,
  type FindLinkJob,
  type NameFindLinkJob,
  type NameFindSongFacts,
  type SongSearchLinkJob,
  type SongSearchVideo,
  type InstallLinkJob,
  type VerifyLinkJob,
  type HttpClient,
  type HttpRequest,
  type HttpResponse,
  type InstalledAddon,
  type LinkJob,
  type LinkJobAnswer,
  type LinkJobAudio,
  type LinkJobDelivery,
  type LinkJobsApi,
  type LinkSongSource,
  type MusicLinkJob,
  type SongMusicSource,
} from '@dancedance/sync-core';
import { MusicFileGoneError, SiteMusicLimitError, type FoundSongChoices, type MakeSongMusic } from './make-song-music';
import type { NameFindOutcome, NameFoundMusic } from './site-name-finds';
import type { SiteSongInstallResult } from './site-song-installs';
import type { SongSearchAddon, SongSearchOutcome } from './site-song-searches';
import type { AddonWait, SiteVideoCheckAnswer } from './site-video-checks';

const PRESENCE_EVERY_MILLISECONDS = 30_000;
/**
 * The site gives up on a find after 20 s with no answer and no keepalive; Sync stops waiting for an addon that is silent
 * that long 2 s before.
 */
const FIND_SILENCE_MILLISECONDS = 18_000;
/** While the addon answers "still working", Sync tells the site so this often, well inside the site's 20 s. */
const FIND_KEEPALIVE_EVERY_MILLISECONDS = 5_000;
/** The link tab's own limit for an addon that keeps working, so a find takes as long on the website as in Sync. */
const MAX_FIND_MILLISECONDS = MAX_SONG_SOURCE_WAIT_SECONDS * 1000;
/** After a failed ask for a job: 1 s, 2 s, 5 s, then every 30 s, so a site that is down isn't hammered. */
const RETRY_WAITS_MILLISECONDS: readonly number[] = [1_000, 2_000, 5_000, 30_000];
/** A site that answers "no job" at once, instead of holding the request, is still asked at most once a second. */
const MIN_ASK_EVERY_MILLISECONDS = 1_000;
// One install at a time: each one runs a whole sync.
const MAX_RUNNING_JOBS_BY_KIND: Readonly<Record<LinkJob['kind'], number>> = { find: 1, music: 2, install: 1, verify: 1, 'name-find': 1, 'song-search': 1 };
const INSTALL_FAILED_REASON = 'Sync couldn’t put the song in your game. Try again.';
/** The site gives a verify job 3 minutes; the addon gets 2.5 of them, so the download and the comparison fit too. */
const MAX_VERIFY_ADDON_WAIT_MILLISECONDS = 150_000;
const VERIFY_FAILED_REASON = 'Sync couldn’t check the music from that video. Try again.';
/** Taken jobs waiting their turn; past this, Sync takes no more until one ends. */
const MAX_WAITING_JOBS = 10;
/** A player's recent finds, so a song found a while ago can still be picked, or tried again. */
const MAX_REMEMBERED_FINDS = 20;
const NO_SONG_SEARCH_ADDON_REASON = 'No addon that can search for songs is on in Sync. Turn one on, then try again.';
const SONG_SEARCH_MUSIC_FAILED_REASON = 'Your addons couldn’t get the music of this video.';

export interface SiteLinkJobsDependencies {
  /** The site's link-job API with this computer's device token; null while the account isn't linked. */
  buildApi(): LinkJobsApi | null;
  /** The addons as the player has them now. */
  getAddons(): readonly InstalledAddon[];
  /** The link tab's own way to find a song and get its music (design v3.122). */
  songs: Pick<MakeSongMusic, 'findSongChoices' | 'prepareMusicForSite' | 'prepareFileForSite' | 'forgetMusic'>;
  /** The addons' network: it starts an addon on this computer that has a start command. */
  addonHttpClient: HttpClient;
  /** One folder per music job in the app's own data folder; removing it also forgets the files in it. */
  jobFiles: { getJobFolder(jobKey: string): string; removeJobFiles(jobKey: string): Promise<void> };
  sourceStore: { load(): Promise<LinkSongSource[]>; save(sources: LinkSongSource[]): Promise<void> };
  computerName: string;
  appVersion: string;
  getNowMilliseconds(): number;
  waitMilliseconds(milliseconds: number): Promise<void>;
  /** One line for the support log: job ids and statuses only, never a link. */
  log(line: string): void;
  /** The site said this computer is signed out. */
  onSignedOut(): void;
  /** "Into my game": syncs now and says whether the library song really is in the game, or why not. */
  installSong(options: { librarySongId: string }): Promise<SiteSongInstallResult>;
  /** A verify job: is the video's music the song? Nothing is installed or uploaded for it. */
  checkVideo(options: { job: VerifyLinkJob; wait: AddonWait }): Promise<SiteVideoCheckAnswer>;
  /** A song picked on the website, by its facts: the first audio-links addon with a music file Sync can read; only addonId's when given. */
  findMusicByName(options: { song: NameFindSongFacts; wait: AddonWait; addonId: string | null }): Promise<NameFindOutcome>;
  /** A song picked on the website, searched for by its facts: the first song-search addon with a usable version. */
  searchSong(options: { song: NameFindSongFacts; wait: AddonWait }): Promise<SongSearchOutcome>;
  /** The music of a version from a song search; only addonId's when given, otherwise each song-search addon in order. */
  findSongSearchMusic(options: { song: NameFindSongFacts; video: SongSearchVideo; wait: AddonWait; addonId: string | null }): Promise<NameFindOutcome>;
}

interface TakenJob {
  job: LinkJob;
  takenAtMilliseconds: number;
}

/**
 * A find whose songs can still be picked: the music job names one by its ref. A link find's songs are downloaded only
 * when picked; a name find's one song is already on this computer, with the facts to ask its addon again if it goes. A
 * song search keeps which addon found its versions, and each version's video, to get the chosen one's music.
 */
type RememberedFind =
  | { kind: 'link'; source: SongMusicSource; musicIdsByRef: ReadonlyMap<string, string> }
  | { kind: 'name'; ref: string; song: NameFindSongFacts; music: NameFoundMusic }
  | { kind: 'song-search'; song: NameFindSongFacts; addon: SongSearchAddon; videosByRef: ReadonlyMap<string, SongSearchVideo> };

type NameRememberedFind = Extract<RememberedFind, { kind: 'name' }>;

/** Why a link song has no music, as one short sentence for the player; never an error's own text, which can hold an address. */
class LinkMusicFailure extends Error {}

/** One find or verify while it runs. It ends when the addon answers or Sync gives up, or early when the site cancels it. */
class RunningJob {
  readonly takenAtMilliseconds: number;
  /** How long an addon that keeps working may take, from when Sync took the job. */
  readonly maxEndMilliseconds: number;
  /** Resolves when the find ends, so no wait or keepalive outlives it. */
  readonly ended: Promise<void>;
  hasAsked = false;
  isKeptAlive = false;
  isEnded = false;
  isCancelled = false;
  private resolveEnded: () => void = () => undefined;

  constructor({ takenAtMilliseconds, maxEndMilliseconds }: { takenAtMilliseconds: number; maxEndMilliseconds: number }) {
    this.takenAtMilliseconds = takenAtMilliseconds;
    this.maxEndMilliseconds = maxEndMilliseconds;
    this.ended = new Promise((resolve) => {
      this.resolveEnded = resolve;
    });
  }

  end(): void {
    this.isEnded = true;
    this.resolveEnded();
  }

  cancel(): void {
    this.isCancelled = true;
    this.end();
  }
}

/**
 * Link jobs from the website (design v3.124), while the app runs and the account is linked: the website relays a link
 * the player pasted, the addon finds the song on this computer, and Sync uploads only its audio. Presence keeps the
 * site's link option in step with the link addons that are on. Finding and getting the music go the link tab's way;
 * the local bridge isn't used, since a phone on another computer can't reach it. Install jobs ("Into my game", design
 * v3.129) come the same way: a library song to put in the game now, with a sync.
 */
export class SiteLinkJobs {
  private readonly dependencies: SiteLinkJobsDependencies;
  private isRunning = false;
  /** Every start and stop counts up, so the loops of an earlier start end even when the app starts again at once. */
  private runNumber = 0;
  private lastSentAddonsKey: string | null = null;
  private readonly waitingJobs: TakenJob[] = [];
  private readonly runningCountsByKind: Record<LinkJob['kind'], number> = { find: 0, music: 0, install: 0, verify: 0, 'name-find': 0, 'song-search': 0 };
  private readonly findsById = new Map<string, RememberedFind>();
  private jobEndListeners: (() => void)[] = [];
  private sources: LinkSongSource[] | null = null;
  private savingSources: Promise<void> = Promise.resolve();

  constructor(dependencies: SiteLinkJobsDependencies) {
    this.dependencies = dependencies;
  }

  /** On start and after linking: presence now and every 30 s, and asking the site for jobs. */
  start(): void {
    if (this.isRunning) return;
    this.isRunning = true;
    this.runNumber += 1;
    void this.sendPresence({ isLeaving: false });
    void this.keepSendingPresence(this.runNumber);
    void this.keepTakingJobs(this.runNumber);
  }

  /** On quit, leaving, so the site shows this computer offline at once; or when the account is unlinked. */
  async stop({ isLeaving }: { isLeaving: boolean }): Promise<void> {
    if (!this.isRunning) return;
    this.stopRunning();
    if (isLeaving) await this.sendPresence({ isLeaving: true });
  }

  /** After an addon was turned on or off, installed or removed: the site's link and name-find options follow at once. */
  handleAddonsChange(): void {
    if (!this.isRunning) return;
    if (getPresenceAddonsKey(this.dependencies.getAddons()) === this.lastSentAddonsKey) return;
    void this.sendPresence({ isLeaving: false });
  }

  private stopRunning(): void {
    this.isRunning = false;
    this.runNumber += 1;
    // Jobs taken but not started stay unanswered; the site times them out.
    this.waitingJobs.length = 0;
    this.notifyJobEnded();
  }

  private handleSignedOut(): void {
    if (!this.isRunning) return;
    this.stopRunning();
    this.dependencies.onSignedOut();
  }

  private async keepSendingPresence(runNumber: number): Promise<void> {
    for (;;) {
      await this.dependencies.waitMilliseconds(PRESENCE_EVERY_MILLISECONDS);
      if (runNumber !== this.runNumber) return;
      await this.sendPresence({ isLeaving: false });
    }
  }

  private async sendPresence({ isLeaving }: { isLeaving: boolean }): Promise<void> {
    const api = this.dependencies.buildApi();
    if (!api) return;
    const addons = this.dependencies.getAddons();
    const presence = buildSyncPresence({ computerName: this.dependencies.computerName, appVersion: this.dependencies.appVersion, addons, isLeaving });
    this.lastSentAddonsKey = getPresenceAddonsKey(addons);
    try {
      await api.reportPresence(presence);
    } catch (error) {
      // Anything else is tried again with the next presence, at most 30 s later.
      if (error instanceof SignedOutError) this.handleSignedOut();
    }
  }

  private async keepTakingJobs(runNumber: number): Promise<void> {
    let failureCount = 0;
    while (runNumber === this.runNumber) {
      if (this.waitingJobs.length >= MAX_WAITING_JOBS) {
        await this.waitForJobToEnd();
        continue;
      }
      const api = this.dependencies.buildApi();
      if (!api) {
        // Unlinked: linking again starts everything afresh.
        this.stopRunning();
        return;
      }
      const askedAtMilliseconds = this.getNow();
      try {
        const job = await api.fetchNextLinkJob();
        failureCount = 0;
        if (runNumber !== this.runNumber) return;
        if (job) this.takeJob(job);
        else await this.waitBeforeAskingAgain(askedAtMilliseconds);
      } catch (error) {
        if (error instanceof SignedOutError) {
          this.handleSignedOut();
          return;
        }
        const retryMilliseconds = RETRY_WAITS_MILLISECONDS[Math.min(failureCount, RETRY_WAITS_MILLISECONDS.length - 1)] ?? MIN_ASK_EVERY_MILLISECONDS;
        failureCount += 1;
        this.dependencies.log(`[link-jobs] asking for a job failed (${describeFailure(error)}); asking again in ${String(retryMilliseconds / 1000)} s`);
        await this.dependencies.waitMilliseconds(retryMilliseconds);
      }
    }
  }

  private async waitBeforeAskingAgain(askedAtMilliseconds: number): Promise<void> {
    const remainingMilliseconds = askedAtMilliseconds + MIN_ASK_EVERY_MILLISECONDS - this.getNow();
    if (remainingMilliseconds > 0) await this.dependencies.waitMilliseconds(remainingMilliseconds);
  }

  private takeJob(job: LinkJob): void {
    this.waitingJobs.push({ job, takenAtMilliseconds: this.getNow() });
    this.logJob({ job, status: 'taken' });
    this.startWaitingJobs();
  }

  /** At most one find and two music jobs at a time; the others wait their turn in the order they came. */
  private startWaitingJobs(): void {
    for (const takenJob of [...this.waitingJobs]) {
      const { kind } = takenJob.job;
      if (this.runningCountsByKind[kind] >= MAX_RUNNING_JOBS_BY_KIND[kind]) continue;
      this.waitingJobs.splice(this.waitingJobs.indexOf(takenJob), 1);
      this.runningCountsByKind[kind] += 1;
      void this.runJob(takenJob).finally(() => {
        this.runningCountsByKind[kind] -= 1;
        this.notifyJobEnded();
        this.startWaitingJobs();
      });
    }
  }

  private waitForJobToEnd(): Promise<void> {
    return new Promise((resolve) => {
      this.jobEndListeners.push(resolve);
    });
  }

  private notifyJobEnded(): void {
    const listeners = this.jobEndListeners;
    this.jobEndListeners = [];
    for (const listener of listeners) listener();
  }

  /** Never throws: a job that goes wrong is logged, and the loop goes on with the next. */
  private async runJob({ job, takenAtMilliseconds }: TakenJob): Promise<void> {
    try {
      if (isLinkJobExpired({ job, nowMilliseconds: this.getNow() })) {
        this.logJob({ job, status: 'expired before it started' });
        return;
      }
      if (job.kind === 'find') await this.runFindJob({ job, takenAtMilliseconds });
      else if (job.kind === 'music') await this.runMusicJob(job);
      else if (job.kind === 'install') await this.runInstallJob(job);
      else if (job.kind === 'name-find') await this.runNameFindJob({ job, takenAtMilliseconds });
      else if (job.kind === 'song-search') await this.runSongSearchJob({ job, takenAtMilliseconds });
      else await this.runVerifyJob({ job, takenAtMilliseconds });
    } catch (error) {
      this.logJob({ job, status: `stopped (${describeFailure(error)})` });
    }
  }

  /**
   * The link tab's way to find a song: the link is checked against the addon's sites first, so a link from any other
   * site never reaches the addon. While the addon answers "still working" (202), Sync keeps asking it as the link tab
   * does, for up to 3 minutes, and tells the site every 5 s so the find stays open. An addon silent for 18 s, or still
   * working after 3 minutes, gets no answer from Sync at all; the site's own timeout then says it isn't answering.
   */
  private async runFindJob({ job, takenAtMilliseconds }: { job: FindLinkJob; takenAtMilliseconds: number }): Promise<void> {
    const linkAddon = findLinkAddon({ addons: this.dependencies.getAddons(), addonId: job.addonId });
    if (!linkAddon) {
      await this.answerJob({ job, answer: { status: 'gone' } });
      return;
    }
    const find = new RunningJob({ takenAtMilliseconds, maxEndMilliseconds: takenAtMilliseconds + MAX_FIND_MILLISECONDS });
    const found = await this.dependencies.songs.findSongChoices({
      addon: linkAddon.addon,
      valuesByInputId: { [linkAddon.linkInput.id]: job.link },
      httpClient: this.buildAddonClientFor(find),
      waitSeconds: (seconds) => this.waitWhileAddonWorks({ job, find, milliseconds: seconds * 1000 }),
      shouldStop: () => find.isCancelled || this.getNow() >= find.maxEndMilliseconds,
    }).finally(() => { find.end(); });
    if (find.isCancelled) {
      this.logJob({ job, status: 'stopped on the site, nothing sent' });
      return;
    }
    if (found.kind === 'found') {
      await this.answerFoundSongs({ job, found, sites: linkAddon.linkInput.sites });
      return;
    }
    const answer = getUnfoundAnswerOrNull(found);
    if (answer) await this.answerJob({ job, answer });
    else this.logJob({ job, status: 'no answer from the addon, nothing sent' });
  }

  private async answerFoundSongs({ job, found, sites }: { job: FindLinkJob; found: Extract<FoundSongChoices, { kind: 'found' }>; sites: readonly string[] }): Promise<void> {
    const results = buildLinkFindResults({ choices: found.choices, link: found.source.link ?? job.link, sites });
    this.rememberFind({ findId: job.id, find: { kind: 'link', source: found.source, musicIdsByRef: new Map(results.map(({ choice, result }) => [result.ref, choice.musicId])) } });
    const delivery = await this.answerJob({ job, answer: { status: 'found', results: results.map(({ result }) => result) } });
    // No music job can come for a find the site never got.
    if (delivery !== 'delivered') this.forgetFind(job.id);
  }

  /**
   * A song picked on the website, found by its facts with the player's own audio-links addons. The site hears "working"
   * every 5 s from the start: several addons may be asked in turn, each may answer 202 for a while, and the music file is
   * downloaded and measured before Sync answers. Sync keeps the file for the music job. When no addon answers at all,
   * nothing is sent, and the site's own timeout says it isn't answering, as for a link find.
   */
  private async runNameFindJob({ job, takenAtMilliseconds }: { job: NameFindLinkJob; takenAtMilliseconds: number }): Promise<void> {
    const run = new RunningJob({ takenAtMilliseconds, maxEndMilliseconds: takenAtMilliseconds + MAX_FIND_MILLISECONDS });
    void this.keepJobAlive({ job, run });
    const outcome = await this.dependencies.findMusicByName({ song: job.song, wait: this.buildAddonWait(run), addonId: null }).catch((): NameFindOutcome => ({ kind: 'no-answer' })).finally(() => { run.end(); });
    if (run.isCancelled) {
      this.logJob({ job, status: 'stopped on the site, nothing sent' });
      return;
    }
    if (outcome.kind === 'found') await this.answerNameFound({ job, music: outcome.music });
    else if (outcome.kind === 'no-addon') await this.answerJob({ job, answer: { status: 'gone' } });
    else if (outcome.kind === 'not-found') await this.answerJob({ job, answer: buildNotFoundAnswer(outcome.reason) });
    else this.logJob({ job, status: 'no answer from the addons, nothing sent' });
  }

  private async answerNameFound({ job, music }: { job: NameFindLinkJob; music: NameFoundMusic }): Promise<void> {
    const result = buildNameFindResult({ song: job.song, measuredLengthSeconds: music.lengthSeconds });
    this.rememberFind({ findId: job.id, find: { kind: 'name', ref: result.ref, song: job.song, music } });
    const delivery = await this.answerJob({ job, answer: { status: 'found', results: [result] } });
    if (delivery !== 'delivered') this.forgetFind(job.id);
  }

  /**
   * A song picked on the website, searched for with the player's own song-search addons: a few versions (videos) for the
   * player to pick from. The site hears "working" every 5 s from the start, as for a name find, and nothing when no
   * addon answers at all, so its own timeout says the computer isn't answering.
   */
  private async runSongSearchJob({ job, takenAtMilliseconds }: { job: SongSearchLinkJob; takenAtMilliseconds: number }): Promise<void> {
    const run = new RunningJob({ takenAtMilliseconds, maxEndMilliseconds: takenAtMilliseconds + MAX_FIND_MILLISECONDS });
    void this.keepJobAlive({ job, run });
    const outcome = await this.dependencies.searchSong({ song: job.song, wait: this.buildAddonWait(run) }).catch((): SongSearchOutcome => ({ kind: 'no-answer' })).finally(() => { run.end(); });
    if (run.isCancelled) {
      this.logJob({ job, status: 'stopped on the site, nothing sent' });
      return;
    }
    if (outcome.kind === 'found') await this.answerSongSearchFound({ job, outcome });
    else if (outcome.kind === 'no-addon') await this.answerJob({ job, answer: { status: 'gone' } });
    else if (outcome.kind === 'not-found') await this.answerJob({ job, answer: buildSongSearchNotFoundAnswer(outcome.reason) });
    else this.logJob({ job, status: 'no answer from the addons, nothing sent' });
  }

  private async answerSongSearchFound({ job, outcome }: { job: SongSearchLinkJob; outcome: Extract<SongSearchOutcome, { kind: 'found' }> }): Promise<void> {
    const choices = buildSongSearchFoundChoices(outcome.choices);
    const videosByRef = new Map(choices.map((choice) => [choice.ref, { id: choice.videoId, pageUrl: choice.pageUrl }]));
    this.rememberFind({ findId: job.id, find: { kind: 'song-search', song: job.song, addon: outcome.addon, videosByRef } });
    const delivery = await this.answerJob({ job, answer: { status: 'found', choices } });
    if (delivery !== 'delivered') this.forgetFind(job.id);
  }

  private buildAddonWait(run: RunningJob): AddonWait {
    return {
      waitSeconds: (seconds) => this.waitWhileRunning({ run, milliseconds: seconds * 1000 }),
      shouldStop: () => run.isCancelled || this.getNow() >= run.maxEndMilliseconds,
    };
  }

  /** "Into my game": answered only once the song's music is in its folder in the game, or with why it isn't. */
  private async runInstallJob(job: InstallLinkJob): Promise<void> {
    const result = await this.dependencies.installSong({ librarySongId: job.songId }).catch((): SiteSongInstallResult => ({ kind: 'failed', reason: INSTALL_FAILED_REASON }));
    await this.answerJob({ job, answer: result.kind === 'installed' ? { status: 'installed' } : { status: result.kind, reason: result.reason } });
  }

  /**
   * Is this video's music the song? The site hears "working" every 5 s from the start: the addon may answer 202 for a
   * while, and the download and the comparison take time too. A 410 to it means the player stopped the check.
   */
  private async runVerifyJob({ job, takenAtMilliseconds }: { job: VerifyLinkJob; takenAtMilliseconds: number }): Promise<void> {
    const run = new RunningJob({ takenAtMilliseconds, maxEndMilliseconds: takenAtMilliseconds + MAX_VERIFY_ADDON_WAIT_MILLISECONDS });
    void this.keepJobAlive({ job, run });
    const answer = await this.dependencies.checkVideo({ job, wait: this.buildAddonWait(run) }).catch((): SiteVideoCheckAnswer => ({ status: 'failed', reason: VERIFY_FAILED_REASON })).finally(() => { run.end(); });
    if (run.isCancelled) {
      this.logJob({ job, status: 'stopped on the site, nothing sent' });
      return;
    }
    await this.answerJob({ job, answer });
  }

  private async waitWhileRunning({ run, milliseconds }: { run: RunningJob; milliseconds: number }): Promise<void> {
    const waitMilliseconds = Math.min(milliseconds, run.maxEndMilliseconds - this.getNow());
    if (waitMilliseconds > 0) await Promise.race([this.dependencies.waitMilliseconds(waitMilliseconds), run.ended]);
  }

  /** The found song the player picked: its music only, as the site takes it, uploaded only while the job is open. */
  private async runMusicJob(job: MusicLinkJob): Promise<void> {
    const jobKey = getLinkJobKey(job.id);
    try {
      this.logJob({ job, status: await this.sendMusic({ job, jobKey }) });
    } catch (error) {
      if (error instanceof SignedOutError) {
        this.handleSignedOut();
        return;
      }
      const reason = error instanceof LinkMusicFailure ? error.message : 'Sync couldn’t send the music. Try again.';
      await this.answerJob({ job, answer: { status: 'failed', reason } });
    } finally {
      // Only the temporary download and its conversion are in the job's folder.
      await this.dependencies.jobFiles.removeJobFiles(jobKey).catch(() => undefined);
    }
  }

  /** The status to log; throws LinkMusicFailure with the reason to send when there is no music. */
  private async sendMusic({ job, jobKey }: { job: MusicLinkJob; jobKey: string }): Promise<string> {
    const find = this.findsById.get(job.findId);
    if (find?.kind === 'name' && find.ref === job.ref) return this.sendNameFoundMusic({ job, jobKey, find });
    const searchedVideo = find?.kind === 'song-search' ? find.videosByRef.get(job.ref) : undefined;
    if (find?.kind === 'song-search' && searchedVideo) return this.sendSongSearchMusic({ job, jobKey, song: find.song, video: searchedVideo, addon: find.addon });
    const isForgottenSearch = find === undefined || find.kind === 'song-search';
    if (isForgottenSearch && job.song && job.video) return this.sendSongSearchMusic({ job, jobKey, song: job.song, video: job.video, addon: null });
    const musicId = find?.kind === 'link' ? find.musicIdsByRef.get(job.ref) : undefined;
    if (find?.kind !== 'link' || musicId === undefined) throw new LinkMusicFailure('Sync no longer has this song. Find it again.');
    const addonName = find.source.addonName;
    if (!findLinkAddon({ addons: this.dependencies.getAddons(), addonId: job.addonId })) throw new LinkMusicFailure(`${addonName} is turned off in Sync.`);
    const folder = await this.makeJobFolder(jobKey);
    const audio = await this.dependencies.songs.prepareMusicForSite({ musicId, folder }).catch((error: unknown) => {
      throw new LinkMusicFailure(error instanceof SiteMusicLimitError ? error.message : `${addonName} couldn’t get the music.`);
    });
    return this.uploadMusic({ job, audio, source: find.source });
  }

  /**
   * A name find's song: the file Sync kept when it found it, or, when that file is gone, the same addon asked again with
   * the same facts. The job's addonId is empty: the find knows which addon it was.
   */
  private async sendNameFoundMusic({ job, jobKey, find }: { job: MusicLinkJob; jobKey: string; find: NameRememberedFind }): Promise<string> {
    const { addonId, addonName } = find.music;
    if (!getNameFindAddons(this.dependencies.getAddons()).some((addon) => addon.manifest.id === addonId)) throw new LinkMusicFailure(`${addonName} is turned off in Sync.`);
    const folder = await this.makeJobFolder(jobKey);
    const prepare = (music: NameFoundMusic): Promise<LinkJobAudio> => this.dependencies.songs.prepareFileForSite({ sourceId: music.sourceId, lengthSeconds: music.lengthSeconds, folder });
    const audio = await prepare(find.music)
      .catch(async (error: unknown) => {
        if (!(error instanceof MusicFileGoneError)) throw error;
        const music = await this.fetchNameFoundMusicAgain(find);
        this.findsById.set(job.findId, { ...find, music });
        return prepare(music);
      })
      .catch((error: unknown) => {
        if (error instanceof LinkMusicFailure) throw error;
        throw new LinkMusicFailure(error instanceof SiteMusicLimitError ? error.message : `${addonName} couldn’t get the music.`);
      });
    return this.uploadMusic({ job, audio, source: { addonId, addonName, link: null } });
  }

  /** The kept file is gone: the addon that found the song gets the same request again, for up to 3 minutes. */
  private async fetchNameFoundMusicAgain(find: NameRememberedFind): Promise<NameFoundMusic> {
    const { addonId, addonName } = find.music;
    const startedAtMilliseconds = this.getNow();
    const run = new RunningJob({ takenAtMilliseconds: startedAtMilliseconds, maxEndMilliseconds: startedAtMilliseconds + MAX_FIND_MILLISECONDS });
    const outcome = await this.dependencies.findMusicByName({ song: find.song, wait: this.buildAddonWait(run), addonId }).finally(() => { run.end(); });
    if (outcome.kind === 'found') return outcome.music;
    throw new LinkMusicFailure(outcome.kind === 'no-addon' ? `${addonName} is turned off in Sync.` : `${addonName} couldn’t get the music.`);
  }

  /**
   * The version the player chose from a song search: its music from the addon that found it, through /audio-links with
   * the version's own video. When Sync no longer knows that addon (addon null, after a restart), the job's own song and
   * video go to each song-search addon in turn. Nothing is checked against a fingerprint: there is none yet.
   */
  private async sendSongSearchMusic({ job, jobKey, song, video, addon }: { job: MusicLinkJob; jobKey: string; song: NameFindSongFacts; video: SongSearchVideo; addon: SongSearchAddon | null }): Promise<string> {
    const music = await this.fetchSongSearchMusic({ song, video, addon });
    const folder = await this.makeJobFolder(jobKey);
    const audio = await this.dependencies.songs.prepareFileForSite({ sourceId: music.sourceId, lengthSeconds: music.lengthSeconds, folder }).catch((error: unknown) => {
      throw new LinkMusicFailure(error instanceof SiteMusicLimitError ? error.message : `${music.addonName} couldn’t get the music.`);
    });
    return this.uploadMusic({ job, audio, source: { addonId: music.addonId, addonName: music.addonName, link: null } });
  }

  /** Asks for the version's music for up to 3 minutes while the addon answers "still working". */
  private async fetchSongSearchMusic({ song, video, addon }: { song: NameFindSongFacts; video: SongSearchVideo; addon: SongSearchAddon | null }): Promise<NameFoundMusic> {
    const startedAtMilliseconds = this.getNow();
    const run = new RunningJob({ takenAtMilliseconds: startedAtMilliseconds, maxEndMilliseconds: startedAtMilliseconds + MAX_FIND_MILLISECONDS });
    const outcome = await this.dependencies.findSongSearchMusic({ song, video, wait: this.buildAddonWait(run), addonId: addon?.addonId ?? null }).finally(() => { run.end(); });
    if (outcome.kind === 'found') return outcome.music;
    if (addon === null) throw new LinkMusicFailure(outcome.kind === 'no-addon' ? NO_SONG_SEARCH_ADDON_REASON : SONG_SEARCH_MUSIC_FAILED_REASON);
    throw new LinkMusicFailure(outcome.kind === 'no-addon' ? `${addon.addonName} is turned off in Sync.` : `${addon.addonName} couldn’t get the music.`);
  }

  private async makeJobFolder(jobKey: string): Promise<string> {
    const folder = this.dependencies.jobFiles.getJobFolder(jobKey);
    await mkdir(folder, { recursive: true });
    return folder;
  }

  /** Uploads only while the job is open, then keeps which addon found the music by the site's song id. */
  private async uploadMusic({ job, audio, source }: { job: MusicLinkJob; audio: LinkJobAudio; source: SongMusicSource }): Promise<string> {
    const api = this.dependencies.buildApi();
    if (!api) return 'signed out, nothing sent';
    const state = await api.fetchLinkJobState(job.id);
    if (state !== 'open') return `${state}, nothing sent`;
    const delivery = await api.uploadLinkJobAudio({ jobId: job.id, audio }).catch((error: unknown) => {
      if (error instanceof SignedOutError) throw error;
      throw new LinkMusicFailure('The music couldn’t be sent to superstep. Try again.');
    });
    if (delivery === 'late') return 'too late, the site keeps nothing';
    await this.saveSource({ songId: job.songId, source });
    return 'audio uploaded';
  }

  private async answerJob({ job, answer }: { job: LinkJob; answer: LinkJobAnswer }): Promise<LinkJobDelivery | null> {
    const api = this.dependencies.buildApi();
    if (!api) return null;
    try {
      const delivery = await api.answerLinkJob({ jobId: job.id, answer });
      this.logJob({ job, status: delivery === 'late' ? `${answer.status}, too late` : answer.status });
      return delivery;
    } catch (error) {
      if (error instanceof SignedOutError) this.handleSignedOut();
      this.logJob({ job, status: `${answer.status} not delivered (${describeFailure(error)})` });
      return null;
    }
  }

  private rememberFind({ findId, find }: { findId: string; find: RememberedFind }): void {
    this.findsById.set(findId, find);
    // A Map keeps the order things were added in, so the oldest finds come first.
    for (const oldFindId of this.findsById.keys()) {
      if (this.findsById.size <= MAX_REMEMBERED_FINDS) return;
      this.forgetFind(oldFindId);
    }
  }

  /** A name find's file stays where Sync keeps addons' files, like any other addon download. */
  private forgetFind(findId: string): void {
    const find = this.findsById.get(findId);
    if (find?.kind === 'link') for (const musicId of find.musicIdsByRef.values()) this.dependencies.songs.forgetMusic(musicId);
    this.findsById.delete(findId);
  }

  /** One after another, so two music jobs that end together don't lose a record. */
  private saveSource({ songId, source }: { songId: string; source: SongMusicSource }): Promise<void> {
    this.savingSources = this.savingSources
      .then(async () => {
        const sources = withLinkSongSource({ sources: this.sources ?? (await this.dependencies.sourceStore.load()), songId, source });
        this.sources = sources;
        await this.dependencies.sourceStore.save(sources);
      })
      .catch(() => undefined);
    return this.savingSources;
  }

  /**
   * After each "still working" (202): from the first one on, the site hears every 5 s that the find goes on. Sync then
   * waits as long as the addon asked, but never past the find's 3 minutes, nor once the site has cancelled it.
   */
  private async waitWhileAddonWorks({ job, find, milliseconds }: { job: FindLinkJob; find: RunningJob; milliseconds: number }): Promise<void> {
    if (!find.isKeptAlive) {
      find.isKeptAlive = true;
      this.logJob({ job, status: 'the addon is still working, keeping the find open' });
      void this.keepJobAlive({ job, run: find });
    }
    const waitMilliseconds = Math.min(milliseconds, find.maxEndMilliseconds - this.getNow());
    if (waitMilliseconds > 0) await Promise.race([this.dependencies.waitMilliseconds(waitMilliseconds), find.ended]);
  }

  /** "working" every 5 s until the job ends; a 410 means the player stopped it on the site, so Sync stops asking. */
  private async keepJobAlive({ job, run }: { job: FindLinkJob | VerifyLinkJob | NameFindLinkJob | SongSearchLinkJob; run: RunningJob }): Promise<void> {
    while (!run.isEnded) {
      const api = this.dependencies.buildApi();
      if (!api) return;
      const delivery = await api.answerLinkJob({ jobId: job.id, answer: { status: 'working' } }).catch((error: unknown) => {
        if (error instanceof SignedOutError) this.handleSignedOut();
        // A keepalive that doesn't arrive is sent again 5 s later.
        return null;
      });
      if (delivery === 'late') {
        run.cancel();
        return;
      }
      await Promise.race([this.dependencies.waitMilliseconds(FIND_KEEPALIVE_EVERY_MILLISECONDS), run.ended]);
    }
  }

  /**
   * The addon's network for one find: an ask that gets no answer within 18 s gives up, starting a local addon included.
   * The first ask counts from when Sync took the job, as the site's own wait does; later ones from when they start.
   */
  private buildAddonClientFor(find: RunningJob): HttpClient {
    const { addonHttpClient } = this.dependencies;
    return {
      requestJson: (request) => this.sendBeforeSilence({ request, find, send: (limitedRequest) => addonHttpClient.requestJson(limitedRequest) }),
      requestText: (request) => this.sendBeforeSilence({ request, find, send: (limitedRequest) => addonHttpClient.requestText(limitedRequest) }),
      requestBytes: (request) => this.sendBeforeSilence({ request, find, send: (limitedRequest) => addonHttpClient.requestBytes(limitedRequest) }),
    };
  }

  private sendBeforeSilence<Body>({ request, find, send }: { request: HttpRequest; find: RunningJob; send: (request: HttpRequest) => Promise<HttpResponse<Body>> }): Promise<HttpResponse<Body>> {
    const silenceEndMilliseconds = (find.hasAsked ? this.getNow() : find.takenAtMilliseconds) + FIND_SILENCE_MILLISECONDS;
    find.hasAsked = true;
    const remainingMilliseconds = Math.min(silenceEndMilliseconds, find.maxEndMilliseconds) - this.getNow();
    if (remainingMilliseconds <= 0) return Promise.reject(buildAddonTimeoutError());
    const silenceEnded = Promise.race([this.dependencies.waitMilliseconds(remainingMilliseconds), find.ended]).then((): never => {
      throw buildAddonTimeoutError();
    });
    return Promise.race([send({ ...request, timeoutMilliseconds: Math.min(request.timeoutMilliseconds, remainingMilliseconds) }), silenceEnded]);
  }

  private logJob({ job, status }: { job: LinkJob; status: string }): void {
    this.dependencies.log(`[link-jobs] ${job.kind} ${job.id}: ${status}`);
  }

  private getNow(): number {
    return this.dependencies.getNowMilliseconds();
  }
}

/** A find that found nothing: the addon's notfound, or notfound for a link the addon's sites don't take; null when the addon didn't answer. */
function getUnfoundAnswerOrNull(found: Exclude<FoundSongChoices, { kind: 'found' }>): LinkJobAnswer | null {
  // The site checks the link too; when its check let through a link the addon's sites don't take, the addon is never asked.
  if (found.kind === 'invalid-input') return { status: 'notfound' };
  if (found.kind === 'not-found') return buildNotFoundAnswer(found.message);
  return null;
}

/** A job's folder name: the site's job id could hold any character, so the folder is named by a hash of it. */
function getLinkJobKey(jobId: string): string {
  return `link-${createHash('sha256').update(jobId).digest('hex').slice(0, 32)}`;
}

function buildAddonTimeoutError(): HttpRequestError {
  return new HttpRequestError({ failure: 'timeout', message: 'The addon took too long to answer.' });
}

/** For the log: what kind of failure, never an error's own text, which can hold an address. */
function describeFailure(error: unknown): string {
  if (error instanceof DancedanceApiError) return `the site answered ${String(error.status)}`;
  if (error instanceof HttpRequestError) return error.failure;
  return error instanceof Error ? error.name : 'unknown';
}
