import { describe, expect, it } from 'vitest';
import { DancedanceApiError, SignedOutError } from '../dancedance-api/dancedance-api-types';
import { HttpRequestError } from '../network/http-client';
import { HARBOR_LIGHTS, NIGHT_DRIVE, PretendGame } from './testing/pretend-game';

const MISSING_SONG = new DancedanceApiError({ status: 404, message: 'superstep answered with an error (404). Try again in a minute.' });

describe('a song whose answer fails while Sync looks for audio', () => {
  it('waits for the next sync, while the other songs arrive', async () => {
    const game = new PretendGame();
    game.library.songs = [HARBOR_LIGHTS, NIGHT_DRIVE];
    game.library.failuresBySongId.set(HARBOR_LIGHTS.librarySongId, MISSING_SONG);
    const outcome = await game.sync();
    expect(await game.listFolder(['superstep'])).toEqual(['Night Drive']);
    expect(outcome.finalPlan.songPlans.map((songPlan) => songPlan.status)).toEqual(['needs-audio', 'synced']);
    expect(outcome.audioResultsBySongId.get(HARBOR_LIGHTS.librarySongId)?.addonMessages).toEqual([MISSING_SONG.message]);

    game.library.failuresBySongId.clear();
    await game.sync();
    expect(await game.listFolder(['superstep'])).toEqual(['Harbor Lights', 'Night Drive']);
  });

  it('changes nothing for songs that are already in the game', async () => {
    const game = new PretendGame();
    game.library.songs = [NIGHT_DRIVE];
    await game.sync();
    game.library.songs = [{ ...NIGHT_DRIVE, chartVersion: 'v2' }, HARBOR_LIGHTS];
    for (const song of game.library.songs) game.library.failuresBySongId.set(song.librarySongId, MISSING_SONG);
    const outcome = await game.sync();
    expect(await game.songsFolder.readText(['superstep', 'Night Drive', 'Night Drive.ssc'])).toContain('#VERSIONTAG:v1;');
    expect(outcome.events.map(({ librarySongId, kind, failure }) => [librarySongId, kind, failure])).toEqual([[HARBOR_LIGHTS.librarySongId, 'failed', 'download-failed'], [NIGHT_DRIVE.librarySongId, 'failed', 'download-failed']]);
    expect(outcome.record.installedSongs.map((song) => song.chartVersion)).toEqual(['v1']);
  });

  it.each([
    ['the network is lost', new HttpRequestError({ failure: 'network', message: 'superstep could not be reached.' })],
    ['superstep takes too long', new HttpRequestError({ failure: 'timeout', message: 'superstep took too long to answer.' })],
    ['the sign-in is refused', new SignedOutError()],
  ])('still stops the whole sync when %s', async (_reason, failure) => {
    const game = new PretendGame();
    game.library.songs = [HARBOR_LIGHTS, NIGHT_DRIVE];
    game.library.failuresBySongId.set(HARBOR_LIGHTS.librarySongId, failure);
    await expect(game.sync()).rejects.toBe(failure);
    expect(await game.listFolder([])).toEqual([]);
  });
});
