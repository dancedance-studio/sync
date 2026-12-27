import { FOLDER_LAYOUTS, isOnThisComputer, loadSavedAddon, loadSavedGenerator, type ActivityLogEvent, type FolderLayout, type InstalledAddon, type InstalledGenerator } from '@dancedance/sync-core';

export const DEFAULT_SITE_URL = 'https://superstep.gg';
const MAX_ACTIVITY_EVENTS = 300;
/** 2: a choice on a song's row is dropped once it is done. Settings from before may hold choices done long ago. */
const SETTINGS_VERSION = 2;

/** Everything the app remembers between runs, except the device token (kept encrypted on its own). */
export interface DesktopSettings {
  version: typeof SETTINGS_VERSION;
  game: { gameName: string; songsFolderPath: string } | null;
  musicFolders: string[];
  layout: FolderLayout;
  shouldUpdateAutomatically: boolean;
  isBackgroundSyncOn: boolean;
  /** "Check for new versions automatically": off means no check at start, none every 6 hours and no download. */
  isAutomaticUpdateCheckOn: boolean;
  /** "Get test versions first": new versions while they are still GitHub pre-releases. */
  shouldGetTestVersionsFirst: boolean;
  /** "Start Sync when Windows starts". */
  shouldStartWithWindows: boolean;
  /** What Sync last wrote in Windows' list of programs to start (src/main/start-with-windows.ts); null when nothing. */
  startWithWindowsCommand: string | null;
  /** The install whose installer answers are already in these settings (src/main/installer-choices.ts). */
  appliedInstallId: string | null;
  /** Files the player chose with "Choose audio…", by library song id. */
  pickedFilePathsBySongId: Record<string, string>;
  addons: InstalledAddon[];
  /** Community generators, each with the time the player agreed to send it their music (when it isn't on this computer). */
  generators: InstalledGenerator[];
  /** When the player agreed that their music goes to superstep's own generator; null until then. */
  dancedanceMusicUploadConsentedAt: string | null;
  /** The start command the player typed and confirmed for an addon or generator on this computer, by its address. */
  startCommandsByBaseUrl: Record<string, string>;
  replaceEditedSongIds: string[];
  removeFromGameSongIds: string[];
  /** Songs that left the library and stay in the game because the player chose "Keep"; Sync asks no more about them. */
  keepInGameSongIds: string[];
  updateSongIds: string[];
  /** The steps in the game when the player pressed "replace" or "remove", by song: the press is about those only. */
  pressedStepsKeysBySongId: Record<string, string>;
  /** The same for "Use library version" on one party list's copy, by list and song. */
  pressedPartyStepsKeysByListId: Record<string, Record<string, string>>;
  /** Newest last, at most MAX_ACTIVITY_EVENTS. */
  activity: ActivityLogEvent[];
  lastSyncAt: string | null;
}

export function buildDefaultSettings(): DesktopSettings {
  return {
    version: SETTINGS_VERSION,
    game: null,
    musicFolders: [],
    layout: 'one-group',
    shouldUpdateAutomatically: true,
    isBackgroundSyncOn: true,
    isAutomaticUpdateCheckOn: true,
    shouldGetTestVersionsFirst: false,
    shouldStartWithWindows: true,
    startWithWindowsCommand: null,
    appliedInstallId: null,
    pickedFilePathsBySongId: {},
    addons: [],
    generators: [],
    dancedanceMusicUploadConsentedAt: null,
    startCommandsByBaseUrl: {},
    replaceEditedSongIds: [],
    removeFromGameSongIds: [],
    keepInGameSongIds: [],
    updateSongIds: [],
    pressedStepsKeysBySongId: {},
    pressedPartyStepsKeysByListId: {},
    activity: [],
    lastSyncAt: null,
  };
}

/** Keeps what is valid from a saved file and fills the rest with defaults, so an older or edited file still loads. */
export function parseSettings(value: unknown): DesktopSettings {
  const defaults = buildDefaultSettings();
  if (typeof value !== 'object' || value === null) return defaults;
  const saved = value as Record<string, unknown>;
  // Older versions didn't save which steps a press to replace or remove was about. Those go, and the song's row asks again.
  const pressedStepsKeysBySongId = getStringsByKey(saved.pressedStepsKeysBySongId);
  const getPressedSongIds = (value: unknown): string[] => getStrings(value).filter((librarySongId) => librarySongId in pressedStepsKeysBySongId);
  return {
    ...defaults,
    game: isSavedGame(saved.game) ? saved.game : null,
    musicFolders: getStrings(saved.musicFolders),
    layout: typeof saved.layout === 'string' && (FOLDER_LAYOUTS as readonly string[]).includes(saved.layout) ? (saved.layout as FolderLayout) : defaults.layout,
    shouldUpdateAutomatically: saved.shouldUpdateAutomatically !== false,
    isBackgroundSyncOn: saved.isBackgroundSyncOn !== false,
    isAutomaticUpdateCheckOn: saved.isAutomaticUpdateCheckOn !== false,
    shouldGetTestVersionsFirst: saved.shouldGetTestVersionsFirst === true,
    shouldStartWithWindows: saved.shouldStartWithWindows !== false,
    startWithWindowsCommand: typeof saved.startWithWindowsCommand === 'string' ? saved.startWithWindowsCommand : null,
    appliedInstallId: typeof saved.appliedInstallId === 'string' ? saved.appliedInstallId : null,
    pickedFilePathsBySongId: getStringsByKey(saved.pickedFilePathsBySongId),
    addons: Array.isArray(saved.addons) ? saved.addons.flatMap((addon) => loadSavedAddon(addon) ?? []) : [],
    generators: Array.isArray(saved.generators) ? saved.generators.flatMap((generator) => loadSavedGenerator(generator) ?? []) : [],
    dancedanceMusicUploadConsentedAt: typeof saved.dancedanceMusicUploadConsentedAt === 'string' ? saved.dancedanceMusicUploadConsentedAt : null,
    // A start command runs a program, so only one for an address on this computer is ever kept.
    startCommandsByBaseUrl: Object.fromEntries(Object.entries(getStringsByKey(saved.startCommandsByBaseUrl)).filter(([baseUrl]) => isOnThisComputer(baseUrl))),
    replaceEditedSongIds: getPressedSongIds(saved.replaceEditedSongIds),
    removeFromGameSongIds: getPressedSongIds(saved.removeFromGameSongIds),
    keepInGameSongIds: getStrings(saved.keepInGameSongIds),
    updateSongIds: getStrings(saved.updateSongIds),
    pressedStepsKeysBySongId,
    pressedPartyStepsKeysByListId: getStringsByKeyByKey(saved.pressedPartyStepsKeysByListId),
    activity: Array.isArray(saved.activity) ? (saved.activity as ActivityLogEvent[]).slice(-MAX_ACTIVITY_EVENTS) : [],
    lastSyncAt: typeof saved.lastSyncAt === 'string' ? saved.lastSyncAt : null,
  };
}

export function withActivity({ settings, events }: { settings: DesktopSettings; events: readonly ActivityLogEvent[] }): DesktopSettings {
  return withLastActivity({ settings, activity: [...settings.activity, ...events] });
}

/** The settings with this Activity, without its oldest events when there are too many. */
export function withLastActivity({ settings, activity }: { settings: DesktopSettings; activity: readonly ActivityLogEvent[] }): DesktopSettings {
  return { ...settings, activity: activity.slice(-MAX_ACTIVITY_EVENTS) };
}

function isSavedGame(value: unknown): value is DesktopSettings['game'] {
  return typeof value === 'object' && value !== null && typeof (value as Record<string, unknown>).songsFolderPath === 'string' && typeof (value as Record<string, unknown>).gameName === 'string';
}

function getStringsByKeyByKey(value: unknown): Record<string, Record<string, string>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).map(([key, stringsByKey]) => [key, getStringsByKey(stringsByKey)]));
}

function getStringsByKey(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null) return {};
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
}

function getStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}
