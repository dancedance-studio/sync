import { DancedanceApiError, SongWriteError } from '@dancedance/sync-core';

const MAX_CAUSE_DEPTH = 8;
const ADDRESS_WITH_QUERY_PATTERN = /(https?:\/\/[^\s?#"')]*)[?#][^\s"')]*/g;

/** An error with everything that caused it, for the support log only: a screen never shows raw errors or addresses. */
export function getSupportErrorText({ error, secret }: { error: unknown; secret: string | null }): string {
  const texts: string[] = [];
  let current = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && current instanceof Error; depth += 1) {
    texts.push(`${current.name}${getCodeText(current)}: ${current.message}`);
    current = current.cause;
  }
  const text = (texts.length > 0 ? texts.join(' < ') : 'an error of an unknown kind').replace(ADDRESS_WITH_QUERY_PATTERN, '$1');
  return secret ? text.replaceAll(secret, '…') : text;
}

/** superstep's own error text may say nothing more than that something broke, and a failed song's is written for the player. */
function getCodeText(error: Error): string {
  if (error instanceof DancedanceApiError) return ` ${String(error.status)}`;
  return error instanceof SongWriteError ? ` ${error.failure}` : '';
}
