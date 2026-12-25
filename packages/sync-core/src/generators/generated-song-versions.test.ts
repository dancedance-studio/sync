import { describe, expect, it } from 'vitest';
import type { PlayerVersion } from '../song-versions/player-version';
import { findSameLibrarySong, type LibrarySongIdentity } from './generated-song-identity';

const PLAYER_VERSION: PlayerVersion = { maker: { kind: 'named', name: '@mika_steps' }, label: 'calm', numberOnPage: null, ladderStatus: 'pending' };

describe('the library song that a self-made song is the same as', () => {
  const song = { title: 'Night Drive', artist: 'Lumen Park', videoId: 'video1' };
  const playersSong: LibrarySongIdentity = { ...song, librarySongId: 'mika', playerVersion: PLAYER_VERSION };
  const ownSong: LibrarySongIdentity = { ...song, librarySongId: 'own' };

  it('is superstep’s own version, wherever it stands in the list', () => {
    expect(findSameLibrarySong({ song, librarySongs: [playersSong, ownSong] })?.librarySongId).toBe('own');
    expect(findSameLibrarySong({ song, librarySongs: [playersSong, { ...ownSong, videoId: null }] })?.librarySongId).toBe('own');
    expect(findSameLibrarySong({ song: { ...song, videoId: null }, librarySongs: [playersSong, ownSong] })?.librarySongId).toBe('own');
  });

  it('is a player’s version when the library has only that one', () => {
    expect(findSameLibrarySong({ song, librarySongs: [playersSong] })?.librarySongId).toBe('mika');
  });
});
