import type { ActivityEvent, SyncOutcome } from '@dancedance/sync-core';

/** What the Activity says of a song whose file was in use: Sync's own sentence can't know by which program, the app looked. */
const GAME_IS_OPEN_MESSAGE = 'StepMania is open. Close it, then try again.';
const ANOTHER_PROGRAM_MESSAGE = 'Another program is using this song. Close it, then try again.';

/**
 * The outcome with who held the songs' files. The game is looked for once, and only after a sync that found a file in
 * use: it can have started in the middle of the sync.
 */
export async function withSongsInUseExplained({ outcome, isGameRunning }: { outcome: SyncOutcome; isGameRunning: () => Promise<boolean> }): Promise<SyncOutcome> {
  if (!outcome.events.some(isFileInUse)) return outcome;
  const isGameOpen = await isGameRunning();
  const message = isGameOpen ? GAME_IS_OPEN_MESSAGE : ANOTHER_PROGRAM_MESSAGE;
  return {
    ...outcome,
    events: outcome.events.map((event) => (isFileInUse(event) ? { ...event, message } : event)),
    songFailures: outcome.songFailures?.map((failure) => (isGameOpen && failure.reason === 'file-in-use' ? { ...failure, reason: 'game-open' } : failure)),
  };
}

function isFileInUse(event: ActivityEvent): boolean {
  return event.kind === 'failed' && event.failure === 'locked';
}
