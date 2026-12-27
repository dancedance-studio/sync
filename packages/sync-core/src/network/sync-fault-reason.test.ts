import { describe, expect, it } from 'vitest';
import { DancedanceApiError, SignedOutError } from '../dancedance-api/dancedance-api-types';
import { SongsFolderError } from '../songs-folder/songs-folder';
import { SongWriteError } from '../writing/song-write-error';
import { HttpRequestError, type HttpFailure } from './http-client';
import { getSyncFaultReasonOrNull } from './sync-fault-reason';

function buildRequestError(failure: HttpFailure): HttpRequestError {
  return new HttpRequestError({ failure, message: 'https://superstep.example/api could not be read.' });
}

describe('getSyncFaultReasonOrNull', () => {
  it.each<[string, unknown, string | null]>([
    ['no network', buildRequestError('network'), 'no-answer'],
    ['no answer in time', buildRequestError('timeout'), 'no-answer'],
    ['an answer that is too large', buildRequestError('too-large'), 'our-error'],
    ['an answer that isn’t JSON', buildRequestError('not-json'), 'our-error'],
    ['an HTTP error', new DancedanceApiError({ status: 500, message: 'superstep answered with an error (500).' }), 'our-error'],
    ['a song superstep doesn’t have', new DancedanceApiError({ status: 404, message: 'No such song.' }), 'our-error'],
    ['being signed out', new SignedOutError(), null],
    ['a full disk', new SongsFolderError({ failure: 'disk-full', message: 'No space.' }), null],
    ['an unknown error', new Error('Something else.'), null],
    ['something that isn’t an error', 'network', null],
  ])('knows whose fault %s is', (_name, error, reason) => {
    expect(getSyncFaultReasonOrNull(error)).toBe(reason);
  });

  it('looks through the errors around it', () => {
    const inner = new SongWriteError({ failure: 'download-failed', message: 'No steps.', cause: buildRequestError('timeout') });
    expect(getSyncFaultReasonOrNull(new Error('Outer.', { cause: inner }))).toBe('no-answer');
    expect(getSyncFaultReasonOrNull(new SongWriteError({ failure: 'download-failed', message: 'No steps.', cause: new SignedOutError() }))).toBeNull();
  });

  it('ends for an error that is its own cause', () => {
    const error = new Error('Round and round.');
    error.cause = error;
    expect(getSyncFaultReasonOrNull(error)).toBeNull();
  });
});
