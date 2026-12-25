import { describe, expect, it } from 'vitest';
import { buildEmptyInstalledSongsRecord, type InstalledSong, type InstalledSongsRecord } from '../ownership/installed-songs';
import type { KnownSong } from './known-song';
import { parseSongVersionFields, WITHHELD_VERSION, type PlayerVersion } from './player-version';
import { getSongVersionWords, type SongVersionWords } from './version-words';
import { getOtherVersionsInGame, getVersionsInGame } from './versions-in-game';

const MIKA_VERSION: PlayerVersion = { maker: { kind: 'named', name: '@mika_steps' }, label: 'calm', numberOnPage: null, ladderStatus: 'pending' };
const OWN_NIGHT_DRIVE: KnownSong = { title: 'Night Drive', artist: 'Lumen Park', songPageId: 'page_night' };
const MIKA_NIGHT_DRIVE: KnownSong = { ...OWN_NIGHT_DRIVE, playerVersion: MIKA_VERSION };
/** From before superstep sent versions. */
const OLD_NIGHT_DRIVE: KnownSong = { title: 'Night Drive', artist: 'Lumen Park' };
const NOBODY: SongVersionWords = { makerName: null, isMakerNamed: false, labelText: null, ladderStatus: null };
const BY_SUPERSTEP: SongVersionWords = { ...NOBODY, makerName: 'superstep', isMakerNamed: true };

function buildCopy({ librarySongId, known, groupName = 'superstep' }: { librarySongId: string; known?: KnownSong; groupName?: string }): InstalledSong {
  return { librarySongId, chartVersion: 'v1', installId: `${groupName}-${librarySongId}`, folderPath: [groupName, librarySongId], chartHashesByFileName: {}, music: { fileName: 'music.ogg', shiftSeconds: 0 }, installedAt: '2026-12-25T10:00:00Z', ...(known ? { known } : {}) };
}

function buildRecord({ installedSongs = [], partySongs = [] }: { installedSongs?: InstalledSong[]; partySongs?: InstalledSong[] }): InstalledSongsRecord {
  return { ...buildEmptyInstalledSongsRecord(), installedSongs, partyFolders: [{ partyListId: 'party', listName: 'Friday', baseName: 'Party - Friday', groupName: 'Party - Friday', installedSongs: partySongs }] };
}

function getWords({ librarySongId, song, record }: { librarySongId: string; song: KnownSong | undefined; record: InstalledSongsRecord }): SongVersionWords {
  return getSongVersionWords({ librarySongId, song, versionsInGame: getVersionsInGame(record) });
}

describe('which words a row says', () => {
  const ownCopy = buildCopy({ librarySongId: 'own', known: OWN_NIGHT_DRIVE });
  const mikaCopy = buildCopy({ librarySongId: 'mika', known: MIKA_NIGHT_DRIVE });

  it('names nobody for superstep’s steps while no other version is in the game', () => {
    expect(getWords({ librarySongId: 'own', song: OWN_NIGHT_DRIVE, record: buildRecord({ installedSongs: [ownCopy] }) })).toEqual(NOBODY);
  });

  it('names superstep while another version is in the game, and stops when that one leaves', () => {
    expect(getWords({ librarySongId: 'own', song: OWN_NIGHT_DRIVE, record: buildRecord({ installedSongs: [ownCopy, mikaCopy] }) })).toEqual(BY_SUPERSTEP);
    expect(getWords({ librarySongId: 'own', song: OWN_NIGHT_DRIVE, record: buildRecord({ installedSongs: [ownCopy] }) })).toEqual(NOBODY);
  });

  it('looks at the whole game, so a version in a party list’s folder counts too', () => {
    const record = buildRecord({ installedSongs: [ownCopy], partySongs: [{ ...mikaCopy, installId: 'copy' }] });
    expect(getWords({ librarySongId: 'own', song: OWN_NIGHT_DRIVE, record })).toEqual(BY_SUPERSTEP);
    expect(getWords({ librarySongId: 'mika', song: MIKA_NIGHT_DRIVE, record })).toMatchObject({ makerName: '@mika_steps' });
  });

  it('counts the same version in two places once', () => {
    expect(getWords({ librarySongId: 'own', song: OWN_NIGHT_DRIVE, record: buildRecord({ installedSongs: [ownCopy], partySongs: [{ ...ownCopy, installId: 'copy' }] }) })).toEqual(NOBODY);
  });

  it('names a player’s maker always, with the label and the step, also when it is the only version', () => {
    expect(getWords({ librarySongId: 'mika', song: MIKA_NIGHT_DRIVE, record: buildRecord({ installedSongs: [mikaCopy] }) })).toEqual({ makerName: '@mika_steps', isMakerNamed: true, labelText: 'calm', ladderStatus: 'pending' });
  });

  it('says the site’s number in the place of a missing label', () => {
    const song = { ...MIKA_NIGHT_DRIVE, playerVersion: { ...MIKA_VERSION, label: null, numberOnPage: 2 } };
    expect(getWords({ librarySongId: 'mika', song, record: buildRecord({}) }).labelText).toBe('#2');
  });

  it.each([['anonymous', 'an anonymous player'], ['left', 'a maker who left'], ['a-kind-from-later', 'a guest']])('takes the site’s words for a maker who is %s, not as a name', (kind, name) => {
    const song = { ...MIKA_NIGHT_DRIVE, playerVersion: { ...MIKA_VERSION, maker: { kind, name } } };
    expect(getWords({ librarySongId: 'mika', song, record: buildRecord({}) })).toMatchObject({ makerName: name, isMakerNamed: false, labelText: 'calm' });
  });

  it('never guesses superstep when it doesn’t know the maker', () => {
    const record = buildRecord({ installedSongs: [buildCopy({ librarySongId: 'old', known: OLD_NIGHT_DRIVE }), mikaCopy] });
    expect(getWords({ librarySongId: 'old', song: OLD_NIGHT_DRIVE, record })).toEqual(NOBODY);
    expect(getWords({ librarySongId: 'old', song: undefined, record })).toEqual(NOBODY);
  });
});

describe('the other versions in the game', () => {
  function getOtherIds({ librarySongId, song, copies }: { librarySongId: string; song: KnownSong; copies: InstalledSong[] }): string[] {
    return getOtherVersionsInGame({ librarySongId, song, versionsInGame: getVersionsInGame(buildRecord({ installedSongs: copies })) }).map((version) => version.librarySongId);
  }

  it('goes by the title and artist only where the site’s page is missing', () => {
    const copies = [buildCopy({ librarySongId: 'own', known: OWN_NIGHT_DRIVE }), buildCopy({ librarySongId: 'old', known: { ...OLD_NIGHT_DRIVE, title: 'night  drive' } }), buildCopy({ librarySongId: 'unknown' }), buildCopy({ librarySongId: 'namesake', known: { ...OWN_NIGHT_DRIVE, songPageId: 'page_other' } })];
    expect(getOtherIds({ librarySongId: 'own', song: OWN_NIGHT_DRIVE, copies })).toEqual(['old']);
    expect(getOtherIds({ librarySongId: 'old', song: OLD_NIGHT_DRIVE, copies })).toEqual(['own', 'namesake']);
  });
});

describe('reading the site’s answer', () => {
  const sentVersion = { maker: { kind: 'named', name: '@mika_steps' }, label: 'calm', numberOnPage: null, ladderStatus: 'pending' };

  it('takes the page and the player’s version, and neither from an older answer', () => {
    expect(parseSongVersionFields({ songPageId: 'page_night', playerVersion: sentVersion })).toEqual({ songPageId: 'page_night', playerVersion: MIKA_VERSION });
    expect(parseSongVersionFields({ songPageId: 'page_night' })).toEqual({ songPageId: 'page_night' });
    expect(parseSongVersionFields({ title: 'Night Drive' })).toEqual({});
  });

  it('leaves out a step it doesn’t know and fields it can’t read', () => {
    const { playerVersion } = parseSongVersionFields({ songPageId: 'page_night', playerVersion: { ...sentVersion, label: 7, numberOnPage: 'two', ladderStatus: 'legendary' } });
    expect(playerVersion).toEqual({ maker: { kind: 'named', name: '@mika_steps' }, label: null, numberOnPage: null, ladderStatus: null });
  });

  it.each([[{}], ['@mika_steps'], [{ maker: { kind: 'named' } }], [{ maker: { kind: 'named', name: ' ' } }]])('never takes a version it can’t read for superstep’s own steps: %j', (playerVersion) => {
    expect(parseSongVersionFields({ songPageId: 'page_night', playerVersion })).toEqual({});
  });

  it('keeps no label, number or step of a withheld version, even if some came along', () => {
    expect(parseSongVersionFields({ playerVersion: { ...sentVersion, maker: { kind: 'withheld', name: 'another player' } } }).playerVersion).toEqual(WITHHELD_VERSION);
  });
});
