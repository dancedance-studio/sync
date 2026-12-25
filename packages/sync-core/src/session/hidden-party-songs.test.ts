import { describe, expect, it } from 'vitest';
import type { LibrarySongDetails } from '../dancedance-api/dancedance-api-types';
import { DancedanceClient } from '../dancedance-api/dancedance-client';
import { buildPartyList, HARBOR_LIGHTS, NIGHT_DRIVE, PretendGame } from './testing/pretend-game';

/** As the site sends a song it hides: marked, with no fingerprint, and still in the list. */
const HIDDEN_HARBOR_LIGHTS: LibrarySongDetails = { ...HARBOR_LIGHTS, hasFingerprint: false, hidden: { message: 'The team removed this version.' } };
const PARTY_FOLDER = ['Party - Friday'];

describe('a hidden song in a party list', () => {
  it('asks for nothing on a computer that never had it, while the list’s other songs arrive', async () => {
    const game = new PretendGame();
    game.library.partyLists = [buildPartyList([HIDDEN_HARBOR_LIGHTS, NIGHT_DRIVE])];
    const outcome = await game.sync();
    expect(await game.listFolder(PARTY_FOLDER)).toEqual(['Night Drive']);
    expect(outcome.finalPlan.partyFolderPlans?.[0]?.songPlans.map((songPlan) => [songPlan.librarySongId, songPlan.status])).toEqual([[NIGHT_DRIVE.librarySongId, 'synced']]);
    expect([...outcome.audioResultsBySongId.keys()]).toEqual([NIGHT_DRIVE.librarySongId]);
    expect([game.library.fetchedFingerprintIds, game.library.fetchedSongFileIds]).toEqual([[NIGHT_DRIVE.librarySongId], [NIGHT_DRIVE.librarySongId]]);
  });

  it('keeps the copy that is in the game as it is, and asks superstep for no newer steps', async () => {
    const game = new PretendGame();
    game.library.partyLists = [buildPartyList([HARBOR_LIGHTS])];
    await game.sync();
    game.library.partyLists = [buildPartyList([{ ...HIDDEN_HARBOR_LIGHTS, chartVersion: 'v2' }])];
    const outcome = await game.sync();
    expect(outcome.events).toEqual([]);
    expect(outcome.finalPlan.partyFolderPlans?.[0]?.songPlans.map((songPlan) => songPlan.status)).toEqual(['synced']);
    expect(await game.songsFolder.readText([...PARTY_FOLDER, 'Harbor Lights', 'Harbor Lights.ssc'])).toContain('#VERSIONTAG:v1;');
    expect(game.library.fetchedSongFileIds).toHaveLength(1);
  });

  it('is forgotten when the player deleted its copy, and leaves with the list', async () => {
    const game = new PretendGame();
    game.library.partyLists = [buildPartyList([HARBOR_LIGHTS, NIGHT_DRIVE])];
    await game.sync();
    await game.songsFolder.removeFolder([...PARTY_FOLDER, 'Harbor Lights']);
    game.library.partyLists = [buildPartyList([HIDDEN_HARBOR_LIGHTS, NIGHT_DRIVE])];
    await game.sync();
    expect(game.record.partyFolders?.[0]?.installedSongs.map((song) => song.librarySongId)).toEqual([NIGHT_DRIVE.librarySongId]);
    game.library.partyLists = [];
    await game.sync();
    expect(await game.listFolder([])).toEqual([]);
  });
});

describe('reading the mark', () => {
  async function readSong(changes: Record<string, unknown>): Promise<LibrarySongDetails | undefined> {
    const partyLists = [{ id: 'party_1', slug: 'friday', name: 'Friday', songs: [{ ...HARBOR_LIGHTS, ...changes }] }];
    const answer = { status: 200, body: JSON.stringify({ partyLists }) };
    const client = new DancedanceClient({ httpClient: { requestJson: () => Promise.reject(new Error('unused')), requestText: () => Promise.resolve(answer), requestBytes: () => Promise.reject(new Error('unused')) }, siteUrl: 'https://site.test', deviceToken: null });
    return (await client.fetchPartyLists())?.[0]?.songs[0];
  }

  it('takes the site’s sentence, and works without the mark or without a sentence', async () => {
    expect((await readSong({ hidden: { cause: 'removed', message: 'The team removed this version.' } }))?.hidden).toEqual({ message: 'The team removed this version.' });
    expect((await readSong({ hidden: { cause: 'removed' } }))?.hidden).toEqual({ message: '' });
    expect((await readSong({}))?.hidden).toBeUndefined();
  });
});
