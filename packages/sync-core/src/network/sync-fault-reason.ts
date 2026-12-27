import { DancedanceApiError } from '../dancedance-api/dancedance-api-types';
import { HttpRequestError, type HttpFailure } from './http-client';

/** Why superstep couldn't be used: nothing came back (maybe the player's internet), or what came back was wrong (never it). */
export type SyncFaultReason = 'no-answer' | 'our-error';

/** For the player, and for the website's "Into my game" window, which shows Sync's sentence as it is. */
export const SYNC_FAULT_MESSAGES: Record<SyncFaultReason, string> = {
  'no-answer': 'Couldn’t reach superstep. Maybe your internet is off.',
  'our-error': 'superstep had an error. It’s not your internet.',
};

const REASONS_BY_HTTP_FAILURE: Record<HttpFailure, SyncFaultReason> = { 'network': 'no-answer', 'timeout': 'no-answer', 'too-large': 'our-error', 'not-json': 'our-error' };
/** More layers than Sync ever wraps around an error, and an end for errors that are their own cause. */
const MAX_CAUSE_DEPTH = 8;

/** null for everything that isn't about superstep's answer: a full disk, a locked file, or a computer that is signed out. */
export function getSyncFaultReasonOrNull(error: unknown): SyncFaultReason | null {
  let current = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && current instanceof Error; depth += 1) {
    if (current instanceof HttpRequestError) return REASONS_BY_HTTP_FAILURE[current.failure];
    if (current instanceof DancedanceApiError) return 'our-error';
    current = current.cause;
  }
  return null;
}
