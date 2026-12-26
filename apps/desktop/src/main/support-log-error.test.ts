import { describe, expect, it } from 'vitest';
import { SongWriteError } from '@dancedance/sync-core';
import { getSupportErrorText } from './support-log-error';

describe('an error in the support log', () => {
  it('has its causes, but no query string and no token', () => {
    const cause = new TypeError('connect ECONNREFUSED with device-token');
    const error = new Error('https://site.test/api/sync/library?code=abc&x=1 could not be reached.', { cause });
    expect(getSupportErrorText({ error, secret: 'device-token' })).toBe('Error: https://site.test/api/sync/library could not be reached. < TypeError: connect ECONNREFUSED with …');
  });

  it('has the code word of a song that couldn’t be written', () => {
    expect(getSupportErrorText({ error: new SongWriteError({ failure: 'not-ours', message: 'A sentence.' }), secret: null })).toBe('SongWriteError not-ours: A sentence.');
  });

  it('has a sentence for something thrown that is no error', () => {
    expect(getSupportErrorText({ error: 'https://site.test/?token=x', secret: null })).toBe('an error of an unknown kind');
  });
});
