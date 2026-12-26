import { describe, expect, it } from 'vitest';
import type { PlayerChoices, SyncPlan } from '../planner/sync-plan-types';
import { getOpenChoices } from '../planner/open-choices';
import { buildPartyList, NIGHT_DRIVE, PretendGame } from './testing/pretend-game';

const LAYOUT_CHART = ['superstep', 'Night Drive', 'Night Drive.ssc'];
const PARTY_CHART = ['Party - Friday', 'Night Drive', 'Night Drive.ssc'];
const REPLACE_NIGHT_DRIVE: PlayerChoices = { replaceEditedSongIds: new Set([NIGHT_DRIVE.librarySongId]), removeFromGameSongIds: new Set(), updateSongIds: new Set() };

async function buildGameWithEditedSong(): Promise<PretendGame> {
  const game = new PretendGame();
  game.library.songs = [NIGHT_DRIVE];
  await game.sync();
  await game.songsFolder.writeText({ path: LAYOUT_CHART, text: 'the player’s first edit' });
  return game;
}

describe('“Use library version” for a song the player edited', () => {
  it('replaces the edit once: the song is synced, and a later edit stays even while the choice is still given', async () => {
    const game = await buildGameWithEditedSong();
    game.choices = REPLACE_NIGHT_DRIVE;
    const outcome = await game.sync();
    expect(await game.songsFolder.readText(LAYOUT_CHART)).toContain('#VERSIONTAG:v1;');
    expect(outcome.finalPlan.songPlans.map((songPlan) => songPlan.status)).toEqual(['synced']);
    expect((await game.sync()).events).toEqual([]);

    game.choices = { ...REPLACE_NIGHT_DRIVE, replaceEditedSongIds: getOpenChoices({ choices: REPLACE_NIGHT_DRIVE, finalPlan: outcome.finalPlan }).replaceEditedSongIds };
    await game.songsFolder.writeText({ path: LAYOUT_CHART, text: 'the player’s second edit' });
    const laterOutcome = await game.sync();
    expect(await game.songsFolder.readText(LAYOUT_CHART)).toBe('the player’s second edit');
    expect(laterOutcome.finalPlan.songPlans.map((songPlan) => songPlan.status)).toEqual(['you-edited-this']);
  });

  it('is tried again by the next sync when the write failed', async () => {
    const game = await buildGameWithEditedSong();
    game.choices = REPLACE_NIGHT_DRIVE;
    game.library.failuresBySongId.set(NIGHT_DRIVE.librarySongId, new Error('offline'));
    const outcome = await game.sync();
    expect(await game.songsFolder.readText(LAYOUT_CHART)).toBe('the player’s first edit');
    expect([...getOpenChoices({ choices: REPLACE_NIGHT_DRIVE, finalPlan: outcome.finalPlan }).replaceEditedSongIds]).toEqual([NIGHT_DRIVE.librarySongId]);
  });

  it('never replaces the edits in a party list’s copy: that copy has no row that asked', async () => {
    const game = new PretendGame();
    game.library.songs = [NIGHT_DRIVE];
    game.library.partyLists = [buildPartyList([NIGHT_DRIVE])];
    await game.sync();
    await game.songsFolder.writeText({ path: LAYOUT_CHART, text: 'an edit to replace' });
    await game.songsFolder.writeText({ path: PARTY_CHART, text: 'an edit to keep' });
    game.choices = REPLACE_NIGHT_DRIVE;
    await game.sync();
    expect(await game.songsFolder.readText(LAYOUT_CHART)).toContain('#VERSIONTAG:v1;');
    expect(await game.songsFolder.readText(PARTY_CHART)).toBe('an edit to keep');
  });
});

describe('getOpenChoices', () => {
  const allChoices: PlayerChoices = { replaceEditedSongIds: new Set(['a']), removeFromGameSongIds: new Set(['a']), updateSongIds: new Set(['a']) };
  const getOpenKinds = (songPlans: SyncPlan['songPlans']): string[] => Object.entries(getOpenChoices({ choices: allChoices, finalPlan: { songPlans, forgetActions: [] } })).flatMap(([kind, ids]) => ((ids as ReadonlySet<string>).size > 0 ? [kind] : []));

  it('keeps a choice only while its own question is open', () => {
    const base = { librarySongId: 'a', actions: [], isWaitingForAddon: false };
    expect(getOpenKinds([{ ...base, status: 'synced' }])).toEqual([]);
    expect(getOpenKinds([])).toEqual([]);
    expect(getOpenKinds([{ ...base, status: 'you-edited-this' }])).toEqual(['replaceEditedSongIds', 'updateSongIds']);
    expect(getOpenKinds([{ ...base, status: 'needs-audio' }])).toEqual(['updateSongIds']);
    expect(getOpenKinds([{ ...base, status: 'removed-from-library' }])).toEqual(['removeFromGameSongIds', 'updateSongIds']);
  });

  it('tries a removal that failed again', () => {
    expect(getOpenKinds([{ librarySongId: 'a', status: 'syncing', actions: [{ kind: 'remove', librarySongId: 'a', at: ['superstep', 'Night Drive'] }], isWaitingForAddon: false }])).toContain('removeFromGameSongIds');
  });
});
