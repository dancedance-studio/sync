import { describe, expect, it } from 'vitest';
import { buildEmptyInstalledSongsRecord, withInstalledSong, withOwnedGroup, type InstalledSongsRecord } from '../ownership/installed-songs';
import { MemorySongsFolder } from '../songs-folder/memory-songs-folder';
import { buildSongsPath, type SongsPath } from '../songs-folder/songs-path';
import { getGroupName, getTargetFolderPaths, type SongFolderFacts } from './folder-layout';
import { getSongFolderMoves } from './layout-change';
import { getPlayerGroupNames } from './player-groups';
import { getSafeFolderName, MAX_FOLDER_NAME_LENGTH } from './safe-folder-name';

const CHEAP_THRILLS: SongFolderFacts = { librarySongId: 'a', title: 'Cheap Thrills', artist: 'Sia', genre: 'Pop' };
const BIEBER_SORRY: SongFolderFacts = { librarySongId: 'b', title: 'Sorry', artist: 'Justin Bieber', genre: 'Pop' };
const BEYONCE_SORRY: SongFolderFacts = { librarySongId: 'c', title: 'Sorry', artist: 'Beyoncé', genre: 'R&B' };

function recordWithInstalled({ librarySongId, folderPath }: { librarySongId: string; folderPath: SongsPath }, record = buildEmptyInstalledSongsRecord()): InstalledSongsRecord {
  return withInstalledSong({ record, installedSong: { librarySongId, folderPath, chartVersion: 'v1', installId: `install-${librarySongId}`, chartHashesByFileName: {}, music: { fileName: 'song.ogg', shiftSeconds: 0 }, installedAt: '2026-10-24T10:00:00Z' } });
}

describe('getGroupName', () => {
  it('keeps the plain name when the player has no folder called that', () => {
    expect(getGroupName({ baseName: 'Pop', playerGroupNames: ['DDR A20', 'Rock'] })).toBe('Pop');
  });

  it('adds the prefix when the player already has that folder, even in other letter case', () => {
    expect(getGroupName({ baseName: 'Pop', playerGroupNames: ['pop'] })).toBe('superstep - Pop');
  });

  it('numbers the prefixed name if the player has that one too', () => {
    expect(getGroupName({ baseName: 'Pop', playerGroupNames: ['Pop', 'superstep - Pop'] })).toBe('superstep - Pop 2');
  });
});

describe('getSafeFolderName', () => {
  it.each([
    ['AC/DC', 'AC DC'],
    ['What? Why: "Me"', 'What Why Me'],
    ['Trailing dots...', 'Trailing dots'],
    ['CON', 'CON _'],
    ['con.txt', 'con.txt _'],
    ['???', 'Untitled'],
    ['Beyoncé', 'Beyonce'],
    ['הזוג הזה', 'הזוג הזה'],
    ['superstep · Pop', 'superstep Pop'],
  ])('%j becomes %j', (name, expected) => {
    expect(getSafeFolderName({ name, fallback: 'Untitled' })).toBe(expected);
  });

  it('shortens long names without cutting a character in half', () => {
    const name = getSafeFolderName({ name: '桜'.repeat(100), fallback: 'Untitled' });
    expect(Array.from(name)).toHaveLength(MAX_FOLDER_NAME_LENGTH);
  });
});

describe('getTargetFolderPaths', () => {
  it('groups by genre and prefixes only the genre the player already uses', () => {
    const targets = getTargetFolderPaths({ songs: [CHEAP_THRILLS, BEYONCE_SORRY], layout: 'by-genre', playerGroupNames: ['POP'], record: buildEmptyInstalledSongsRecord() });
    expect(targets.get('a')).toEqual(['superstep - Pop', 'Cheap Thrills']);
    expect(targets.get('c')).toEqual(['R&B', 'Sorry']);
  });

  it('gives a second song with the same title its artist, and never renames the installed one', () => {
    const record = recordWithInstalled({ librarySongId: 'c', folderPath: buildSongsPath('superstep', 'Sorry') });
    const targets = getTargetFolderPaths({ songs: [BIEBER_SORRY, BEYONCE_SORRY], layout: 'one-group', playerGroupNames: [], record });
    expect(targets.get('c')).toEqual(['superstep', 'Sorry']);
    expect(targets.get('b')).toEqual(['superstep', 'Sorry (Justin Bieber)']);
  });

  it('never picks a folder name the player already put inside our group', () => {
    const targets = getTargetFolderPaths({
      songs: [CHEAP_THRILLS],
      layout: 'one-group',
      playerGroupNames: [],
      record: buildEmptyInstalledSongsRecord(),
      foreignFolderNamesByGroupKey: new Map([['superstep', ['cheap thrills']]]),
    });
    expect(targets.get('a')).toEqual(['superstep', 'Cheap Thrills (Sia)']);
  });
});

describe('songs written in another script', () => {
  const MERGUI: SongFolderFacts = { librarySongId: 'd', title: 'הזוג הזה', artist: 'מרגי', titleTransliteration: 'HaZug HaZe', artistTransliteration: 'Mergui', genre: 'Pop' };

  it('are named by their English-letter spelling', () => {
    const record = buildEmptyInstalledSongsRecord();
    expect(getTargetFolderPaths({ songs: [MERGUI], layout: 'one-group', playerGroupNames: [], record }).get('d')).toEqual(['superstep', 'HaZug HaZe']);
    expect(getTargetFolderPaths({ songs: [MERGUI], layout: 'by-artist', playerGroupNames: [], record }).get('d')).toEqual(['Mergui', 'HaZug HaZe']);
  });
});

describe('a layout change', () => {
  it('moves only installed songs whose group changes', () => {
    let record = recordWithInstalled({ librarySongId: 'a', folderPath: buildSongsPath('superstep', 'Cheap Thrills') });
    record = recordWithInstalled({ librarySongId: 'c', folderPath: buildSongsPath('superstep', 'Sorry') }, record);
    const targets = getTargetFolderPaths({ songs: [CHEAP_THRILLS, BEYONCE_SORRY], layout: 'by-artist', playerGroupNames: ['Sia'], record });
    expect(getSongFolderMoves({ record, targetPathsBySongId: targets })).toEqual([
      { librarySongId: 'a', from: ['superstep', 'Cheap Thrills'], to: ['superstep - Sia', 'Cheap Thrills'] },
      { librarySongId: 'c', from: ['superstep', 'Sorry'], to: ['Beyonce', 'Sorry'] },
    ]);
  });
});

describe('the My groups layout', () => {
  const WARM_UP_THRILLS: SongFolderFacts = { ...CHEAP_THRILLS, groupFolderName: 'Warm-up' };
  const UNGROUPED_SORRY: SongFolderFacts = { ...BEYONCE_SORRY, groupFolderName: null };

  it('puts each song in its group’s folder, and songs in no group in Ungrouped', () => {
    const targets = getTargetFolderPaths({ songs: [WARM_UP_THRILLS, UNGROUPED_SORRY, BIEBER_SORRY], layout: 'my-groups', playerGroupNames: [], record: buildEmptyInstalledSongsRecord() });
    expect(targets.get('a')).toEqual(['superstep - Warm-up', 'Cheap Thrills']);
    expect(targets.get('b')).toEqual(['superstep - Ungrouped', 'Sorry']);
    expect(targets.get('c')).toEqual(['superstep - Ungrouped', 'Sorry (Beyonce)']);
  });

  it('keeps folder names plain English letters and safe on Windows', () => {
    const song: SongFolderFacts = { ...CHEAP_THRILLS, groupFolderName: 'Café: "Night"' };
    expect(getTargetFolderPaths({ songs: [song], layout: 'my-groups', playerGroupNames: [], record: buildEmptyInstalledSongsRecord() }).get('a')).toEqual(['superstep - Cafe Night', 'Cheap Thrills']);
  });

  it('numbers a group the player already has a folder for', () => {
    const targets = getTargetFolderPaths({ songs: [WARM_UP_THRILLS], layout: 'my-groups', playerGroupNames: ['SUPERSTEP - warm-up'], record: buildEmptyInstalledSongsRecord() });
    expect(targets.get('a')).toEqual(['superstep - Warm-up 2', 'Cheap Thrills']);
  });

  it('moves the installed songs when switching to it', () => {
    const record = recordWithInstalled({ librarySongId: 'a', folderPath: buildSongsPath('Pop', 'Cheap Thrills') });
    const targets = getTargetFolderPaths({ songs: [WARM_UP_THRILLS], layout: 'my-groups', playerGroupNames: [], record });
    expect(getSongFolderMoves({ record, targetPathsBySongId: targets })).toEqual([{ librarySongId: 'a', from: ['Pop', 'Cheap Thrills'], to: ['superstep - Warm-up', 'Cheap Thrills'] }]);
  });

  it('moves a song whose group changed on the site, keeping its folder name', () => {
    const record = recordWithInstalled({ librarySongId: 'a', folderPath: buildSongsPath('superstep - Warm-up', 'Cheap Thrills') });
    const regrouped: SongFolderFacts = { ...WARM_UP_THRILLS, groupFolderName: 'Marathon night' };
    const unchanged = getTargetFolderPaths({ songs: [WARM_UP_THRILLS], layout: 'my-groups', playerGroupNames: [], record });
    expect(getSongFolderMoves({ record, targetPathsBySongId: unchanged })).toEqual([]);
    const moved = getTargetFolderPaths({ songs: [regrouped], layout: 'my-groups', playerGroupNames: [], record });
    expect(moved.get('a')).toEqual(['superstep - Marathon night', 'Cheap Thrills']);
  });

  it('puts every song in Ungrouped when the site sends no groups', () => {
    expect(getTargetFolderPaths({ songs: [CHEAP_THRILLS], layout: 'my-groups', playerGroupNames: [], record: buildEmptyInstalledSongsRecord() }).get('a')).toEqual(['superstep - Ungrouped', 'Cheap Thrills']);
  });
});

describe('getPlayerGroupNames', () => {
  it('lists the top-level folders Sync did not create', async () => {
    const songsFolder = new MemorySongsFolder();
    songsFolder.addFolder(['DDR A20']);
    songsFolder.addFolder(['superstep']);
    await songsFolder.writeText({ path: ['readme.txt'], text: 'not a group' });
    const record = withOwnedGroup({ record: buildEmptyInstalledSongsRecord(), groupName: 'superstep' });
    expect(await getPlayerGroupNames({ songsFolder, record })).toEqual(['DDR A20']);
  });
});
