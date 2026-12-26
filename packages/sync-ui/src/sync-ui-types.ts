import type { FolderLayout, GeneratorDifficulty, SongFailureReason, SongSourceInput, SongSyncStatus, SongVersionWords, LibrarySongChoice, VersionWithdrawal } from '@dancedance/sync-core';

/** The website shows browser permission prompts; the desktop app has a tray and background sync. */
export type SyncPlatform = 'website' | 'desktop';

/** Options is the desktop app's own: the website has no versions to update and nothing to start with Windows. */
export type SyncScreen = 'songs' | 'audio-sources' | 'generators' | 'folder-layout' | 'activity' | 'account' | 'options';

/** Levels in the game's order (Beginner, Easy, Medium, Hard, Challenge); null when that chart doesn't exist. */
export type DifficultyLevels = readonly [number | null, number | null, number | null, number | null, number | null];

export type SongAudioSource =
  | { kind: 'music-folder' }
  | { kind: 'picked-file' }
  | { kind: 'addon'; addonName: string }
  | { kind: 'none' };

export type SongSyncStep = 'finding-audio' | 'checking-edit' | 'lining-up' | 'writing-to-game';

/** Where a song is in the sync that is running now. */
export type SongSyncProgress = { kind: 'working'; step: SongSyncStep } | { kind: 'waiting-in-line' };

export type SongAction = 'sync' | 'choose-audio' | 'use-different-file' | 'update' | 'keep-mine' | 'replace-with-dancedance' | 'remove-from-game' | 'keep-in-game';

/** A song's status on the screen: the plan's, or that the last sync couldn't bring it and none runs now. */
export type SongRowStatus = SongSyncStatus | 'could-not-sync';

/** Why a song says "Couldn’t sync", and what the game has of it. */
export interface SongFailureView {
  reason: SongFailureReason;
  /** The steps from before are still in the game. */
  isInGame: boolean;
}

export interface SongRowView {
  librarySongId: string;
  title: string;
  artist: string;
  genre: string | null;
  coverArtUrl: string | null;
  levels: DifficultyLevels;
  status: SongRowStatus;
  /** Set with the status 'could-not-sync'. */
  failure?: SongFailureView;
  audioSource: SongAudioSource;
  /** When the song was added to the library (milliseconds since 1970), for the "Recently added" sort. */
  addedAt: number;
  progress?: SongSyncProgress | null;
  /** A short line under the status, for example "Keeping your version". */
  note?: string | null;
  /** Leave it out to offer the status's usual choices; an empty list once the player has chosen. */
  statusActions?: readonly SongAction[];
  /**
   * Whose steps the song has, from the shared rule getSongVersionWords(); the row then has no genre. Leave it out for the
   * row as it was before versions.
   */
  version?: SongVersionWords;
  /**
   * For the question before removing the song, which "Remove from game" on the row then asks too. Leave it out for the
   * question as it was before versions, and a row that removes at once.
   */
  removal?: SongRemovalView;
}

/** What the question before removing a song says about the song's other versions in the game. */
export interface SongRemovalView {
  /** The song's folder in the game: "Songs/superstep/Night Drive". */
  gameFolderPath: string;
  otherVersionCount: number;
  /** Who made the one other version that stays, ready to stand after "by "; null for none, several, or an unknown maker. */
  otherMakerName: string | null;
  /** False when Sync doesn't know whose steps these are: the question then shows the song's folder. */
  isMakerKnown: boolean;
  /** Whether the question shows the song's row again, so the player sees which version it is. */
  shouldShowRow: boolean;
  /** Why the version can't be downloaded again, when the team hid or removed it. */
  withdrawal: VersionWithdrawal | null;
}

export type AudioEditMatch = 'same' | 'different' | 'unknown';

export interface AudioMatchView {
  fileName: string | null;
  edit: AudioEditMatch;
  /** For example "Moved the steps 0.18 s later to fit your copy." */
  timingText: string;
  /** From 0 (nothing to check yet) to 10 (very sure). */
  confidence: number;
}

export interface SongDetailsView {
  song: SongRowView;
  album: string | null;
  bpmText: string;
  lengthText: string;
  statusNote: string | null;
  audioMatch: AudioMatchView;
  /** For example "Songs/Pop/Cheap Thrills"; null while the song is not in the game. */
  gameFolderPath: string | null;
  chartVersionText: string;
  /** What the newer chart does better, when the status is "Update available". */
  updateNote: string | null;
}

export interface ConnectedGameView {
  gameName: string;
  songsFolderPath: string;
}

export interface FoundGameView {
  gameId: string;
  gameName: string;
  versionText: string | null;
  songsFolderPath: string;
  songCountText: string;
}

export interface PlayerGroupView {
  groupName: string;
  songCount: number;
}

export type MusicFolderScanState = 'scanned' | 'scanning' | 'waiting';

export interface MusicFolderView {
  folderPath: string;
  scanState: MusicFolderScanState;
  /** For example "1,240 files · 15 library songs found". */
  summaryText: string;
}

export interface PickedFileView {
  librarySongId: string;
  title: string;
  fileName: string;
  status: SongRowStatus;
}

export type AddonHealth = { kind: 'working'; note: string } | { kind: 'not-answering'; note: string };

/** One addon setting the player picks from a short list, for example "What to get: Music only / Music and video". */
export interface AddonOptionView {
  optionId: string;
  label: string;
  choices: readonly { value: string; label: string }[];
  /** The player's current pick (the addon's default until they change it). */
  value: string;
}

export interface AddonView {
  addonId: string;
  name: string;
  version: string;
  author: string;
  providesText: string;
  isEnabled: boolean;
  health: AddonHealth;
  options: readonly AddonOptionView[];
  /** False for an addon that only brings new songs: it is never asked for a library song's music. Missing means true. */
  isAudioSource?: boolean;
  /** Why Sync ignores an ability the addon declares, for example song search without audio links. Missing means none. */
  ignoredAbilityNote?: string;
  isNew?: boolean;
}

/** What the addon's own description says about itself, shown before the player agrees to install it. */
export interface AddonInstallPreview {
  address: string;
  name: string;
  version: string;
  author: string;
  /** For example "Audio and video links"; what Sync will ask it for. */
  providesText?: string;
  /** Picked on the consent step, before installing; each starts at the addon's default. */
  options: readonly AddonOptionView[];
  /** True for a song source: it also sees what the player types in its tab on the Make a song page. */
  seesWhatYouType?: boolean;
  /** Desktop only: the command Sync runs to start an addon on this computer, as the player typed it. */
  startCommand?: string | null;
}

/** Step 1 of adding an addon or a generator. The start command is only for one on this computer, in the desktop app. */
export interface ServiceLookupRequest {
  address: string;
  startCommand: string | null;
}

export type AddonLookupResult = { kind: 'found'; addon: AddonInstallPreview } | { kind: 'failed'; message: string };

export interface LayoutPreviewGroup {
  groupName: string;
  /** Shown next to the group, for example "23 songs". */
  tagText?: string;
  songTitles: readonly string[];
  moreSongCount?: number;
  /** The "My groups" folder for songs in no group, drawn apart from the player's groups. */
  isUngrouped?: boolean;
  /** A "My groups" folder's colour as a hex, the group's colour on the site; the folder is cyan without one. */
  folderColorHex?: string;
  /** A party list's folder: pink, with its end time as the tag ("ends in 2d"). */
  isPartyFolder?: boolean;
  /** Shown after each song, for example "copy" in a party folder. */
  songTagText?: string;
}

export interface LayoutPreview {
  groups: readonly LayoutPreviewGroup[];
  /** For example "+ 5 more genres". */
  moreGroupsText?: string;
}

export type LayoutPreviewsByLayout = Readonly<Record<FolderLayout, LayoutPreview>>;

/** `write-failed`: a song couldn't be written (full disk, StepMania open…); its details say what to do. */
export type ActivityKind =
  | 'sync-finished' | 'added' | 'updated' | 'lined-up' | 'no-audio' | 'different-edit' | 'removed' | 'kept-edits' | 'addon-not-answering' | 'moved' | 'connected' | 'write-failed'
  /** Making a song with a generator: started or still going, in the game (or the library), stopped by a problem, cancelled. */
  | 'generating' | 'generated' | 'generate-failed' | 'generate-cancelled'
  /** Songs superstep's answer stopped, and superstep not answering or answering with an error to all of it. */
  | 'could-not-sync' | 'no-answer' | 'our-error';

export interface ActivityEntryView {
  entryId: string;
  kind: ActivityKind;
  dayText: string;
  timeText: string;
  /** The sentence is textBefore + highlightedText (bold) + textAfter, for example "Added " + "Cheap Thrills" + " to Pop". */
  textBefore: string;
  highlightedText: string;
  /** Between the song's name and textAfter: " by @mika_steps · calm". */
  version?: { makerName: string | null; labelText: string | null };
  textAfter: string;
  summaryText: string;
  /** names: the songs a label is about, each on its own line; the value is then empty. */
  details: readonly { label: string; value: string; names?: readonly string[] }[];
}

/** A party list's folder in the game, as the Songs screen lists it. */
export interface PartyFolderView {
  partyListId: string;
  listName: string;
  /** For example "Songs/Party - Maya's birthday". */
  folderText: string;
  /** For example "5 songs in your game"; copies, so the same songs can be in their layout folders too. */
  songCountText: string;
  /** For example "2 need audio"; null when every ready song is in. */
  needsYouText: string | null;
  /** For example "Ends in 2d"; null when the list has no end, or has ended. */
  endsText: string | null;
  /** The list ended, was deleted or isn't synced any more: the folder goes on this sync or the next. */
  isLeaving: boolean;
  /** The copies that keep the player's own steps, and could have the library's instead. Missing: none. */
  songsWithOwnSteps?: readonly { librarySongId: string; title: string }[];
}

/** 'no-answer' and 'our-error': superstep couldn't be read, the same two reasons as SyncFaultReason. */
export type TrayStatus = 'synced' | 'syncing' | 'needs-attention' | 'paused' | 'no-answer' | 'our-error';

/** Where the installed app is with new versions, as Options shows it. Only a check the player started can fail out loud. */
export type UpdateCheckView =
  | { kind: 'not-checked' }
  | { kind: 'checking' }
  | { kind: 'up-to-date' }
  | { kind: 'downloading'; version: string }
  | { kind: 'ready'; version: string }
  | { kind: 'failed' };

/** Options › versions: an installed copy checks GitHub for new versions; a copy run from source gets them from git. */
export type AppVersionsView =
  | { kind: 'from-source'; currentVersion: string }
  | { kind: 'installed'; currentVersion: string; updateCheck: UpdateCheckView; isAutomaticCheckOn: boolean; shouldGetTestVersionsFirst: boolean };

export interface LinkedComputerView {
  computerId: string;
  computerName: string;
  /** For example "Windows 11 · linked Oct 3, 2026". */
  systemText: string;
  isOnline: boolean;
  lastSyncText: string;
  gameName: string;
}

export type SignInState =
  | { kind: 'waiting-for-code'; code: string; expiresInText: string; computerName: string; systemName: string }
  | { kind: 'signed-in'; playerName: string; computerName: string };

export type LinkCodeState = 'typing' | 'miss' | 'great' | 'linked';

/** Where an addon or generator runs: on this computer the music stays here, on the internet it is sent there. */
export type ServiceLocationView = { kind: 'this-computer' } | { kind: 'internet'; address: string };

/** superstep's own generator: always listed first, and used when the player doesn't pick another one. */
export interface DancedanceGeneratorView {
  /** The player's tokens; null when Sync doesn't know them. */
  tokenCount: number | null;
  /** Where the player buys tokens, opened in their browser. */
  tokensHref: string;
  /** What it can make; null while superstep can't be reached. */
  difficulties: readonly GeneratorDifficulty[] | null;
  /** The sentence to agree to before the first song, since superstep receives the music too; null once agreed. */
  musicUploadWarning: string | null;
}

/** A community generator the player added. */
export interface GeneratorView {
  generatorId: string;
  name: string;
  version: string;
  author: string;
  description: string;
  location: ServiceLocationView;
  /** Desktop only: the command Sync runs to start it, when the player gave one. */
  startCommand: string | null;
  /** What it can make, in game order. */
  difficulties: readonly GeneratorDifficulty[];
  options: readonly AddonOptionView[];
  /** The sentence to agree to before the next song, when the player hasn't agreed yet; null otherwise. */
  musicUploadWarning: string | null;
  isNew?: boolean;
}

/** What the generator's own description says about itself, shown before the player adds it. */
export interface GeneratorInstallPreview {
  address: string;
  name: string;
  version: string;
  author: string;
  description: string;
  location: ServiceLocationView;
  difficulties: readonly GeneratorDifficulty[];
  options: readonly AddonOptionView[];
  startCommand: string | null;
}

export type GeneratorLookupResult = { kind: 'found'; generator: GeneratorInstallPreview } | { kind: 'failed'; message: string };

/** Music the player picked for a new song: a file, a file from their music folders, or a song a song source found. */
export interface MusicChoiceView {
  /** The platform's id for this music; the screens never see a file path. */
  musicId: string;
  title: string;
  artist: string;
  /** Where it comes from, for example the file's folder, "From Song Scout", or the site of the link it was found by. */
  sourceText: string;
  /** For example "3:21"; null when not known. */
  lengthText: string | null;
  /** True when a video comes with it (from a song source): it plays behind the steps. */
  hasVideo: boolean;
}

/** A search addon's own tab on the Make a song page, drawn by Sync from the addon's declared search inputs. */
export interface SongSourceTabView {
  addonId: string;
  name: string;
  inputs: readonly SongSourceInput[];
}

/** The one Links tab on the Make a song page: the link fields of every link addon that is on, as one field. */
export interface LinksTabView {
  /** In the order the player added the addons: a link goes to the first one whose sites take it. */
  linkFields: readonly LinkFieldView[];
  /** Every site of every link field, each once, in that order. */
  sites: readonly string[];
}

/** One link addon's link field, which the Links tab hands the links on its sites to. */
export interface LinkFieldView {
  addonId: string;
  inputId: string;
  sites: readonly string[];
}

export interface SongSourceSearchRequest {
  addonId: string;
  valuesByInputId: Readonly<Record<string, string>>;
}

export type SongSourceSearchResult =
  /** One song, or a few for the player to pick from, best first. */
  | { kind: 'found'; musics: readonly MusicChoiceView[] }
  /** The addon's own sentence: nothing found for what the player typed. */
  | { kind: 'not-found'; message: string }
  | { kind: 'not-answering'; message: string }
  /** What the player typed in one field breaks its rules; shown under that field. */
  | { kind: 'invalid-input'; inputId: string; message: string }
  | { kind: 'stopped' };

export interface MakeSongRequest {
  musicId: string;
  generatorId: string;
  difficulties: readonly GeneratorDifficulty[];
  /** True when the player saw "Your music file will be sent to …" and went on. */
  hasAgreedToMusicUpload: boolean;
  /** Set when the song was preselected (see PreselectedSongView), so the platform keeps where the request came from. */
  preselectionKey?: string;
}

/**
 * A song Make a song opens with, for example from a link on the website. Only its name is known: the player still picks
 * the music, so Make a song starts by searching their music folders for it.
 */
export interface PreselectedSongView {
  /** New for every link, so the same song asked for twice opens Make a song twice. */
  preselectionKey: string;
  title: string;
  artist: string | null;
}

export type MakeSongResult = { kind: 'started'; jobKey: string } | { kind: 'failed'; message: string };

/** working: sending the music or being made; the rest are where the job ended, or a question for the player. */
export type GeneratorJobStateView = 'working' | 'needs-library-choice' | 'done' | 'failed' | 'cancelled';

/** A song being made, or recently made, with a generator. */
export interface GeneratorJobView {
  jobKey: string;
  songTitle: string;
  songArtist: string;
  generatorName: string;
  isDancedance: boolean;
  state: GeneratorJobStateView;
  /** For example "Placing the steps"; the generator's own words when it gives them. */
  stageText: string;
  progressPercent: number | null;
  /** Why it failed, or why the generator couldn't stop it. */
  message: string | null;
  /** "Keep the library song, or the generated one?", while the player hasn't answered. */
  libraryChoiceQuestion: string | null;
  /** Where the finished song went. */
  doneText: string | null;
}

export interface LibraryChoiceAnswer {
  jobKey: string;
  choice: LibrarySongChoice;
}

/** A song in "My generated songs" in the game. */
/** Desktop only: the website plays the player's generated songs from Sync on this computer, after a one-time pairing. */
export interface BrowserPairingView {
  /** Where the website reads the songs, like `http://127.0.0.1:47821`; null when Sync couldn't open it. */
  bridgeAddress: string | null;
  /** `ABCD-EFGH` while Sync waits for the player to type it on the website; null otherwise. */
  code: string | null;
  pairedBrowserCount: number;
}

export interface GeneratedSongView {
  songKey: string;
  title: string;
  artist: string;
  generatorName: string;
  /** For example "Easy, Medium and Hard". */
  difficultiesText: string;
  /** Each made chart's level, in game order; null when the song was written before Sync kept levels. */
  levels: DifficultyLevels | null;
  /** For example "Songs/My generated songs/Night Drive". */
  folderText: string;
  madeAtText: string;
  /** True when the generator said how it made the song ("How it was made"). */
  hasReport: boolean;
  /**
   * "Music from Open Audio Links: https://…", under "How it was made"; null or missing for music from the player's own
   * files (optional, so platforms that build these views themselves keep working).
   */
  musicSourceText?: string | null;
}
