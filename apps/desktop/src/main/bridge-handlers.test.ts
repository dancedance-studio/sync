import { describe, expect, it, vi } from 'vitest';
import { buildBridgeHandlers, InvalidBridgeArgumentError } from './bridge-handlers';
import type { SyncController } from './sync-controller';

function buildRecordingController(): { controller: SyncController; calls: unknown[][] } {
  const calls: unknown[][] = [];
  const controller = new Proxy({}, { get: (_target, name) => vi.fn((...arguments_: unknown[]) => { calls.push([name, ...arguments_]); return Promise.resolve(); }) }) as unknown as SyncController;
  return { controller, calls };
}

describe('bridge handlers', () => {
  it('passes checked arguments to the controller', async () => {
    const { controller, calls } = buildRecordingController();
    const handlers = buildBridgeHandlers(controller);
    await handlers.runSongAction({ librarySongId: 'song_7', action: 'choose-audio' });
    await handlers.runPartyCopyAction({ partyListId: 'party_maya', librarySongId: 'song_7', action: 'replace-with-dancedance', extra: 'dropped' });
    await handlers.setLayout('by-genre');
    await handlers.setAddonEnabled({ addonId: 'indie.tapes', isEnabled: false });
    await handlers.setAddonOption({ addonId: 'indie.tapes', optionId: 'media', value: 'audio', extra: 'dropped' });
    await handlers.installAddon({ address: 'https://tapes.example.org', name: 'Indie Tapes', version: '1.0.0', author: 'hyperpad', options: [{ optionId: 'media', label: 'What to get', choices: [{ value: 'audio', label: 'Music only' }, { value: 'audio-and-video', label: 'Music and video' }], value: 'audio' }] });
    await handlers.lookUpGenerator({ address: 'http://127.0.0.1:7700', startCommand: 'C:/gen/start.cmd' });
    await handlers.makeSong({ musicId: 'file:abc', generatorId: 'dancedance:default', difficulties: ['Easy', 'Hard'], hasAgreedToMusicUpload: true, extra: 'dropped' });
    await handlers.makeSong({ musicId: 'file:neon', generatorId: 'stepcat.tap-forge', difficulties: ['Easy'], hasAgreedToMusicUpload: false, preselectionKey: 'link-1' });
    await handlers.dismissPreselectedSong('link-1');
    await handlers.answerLibraryChoice({ jobKey: 'job-1', choice: 'keep-library-song' });
    await handlers.findSongWithSource({ addonId: 'clip.songs', valuesByInputId: { link: 'https://clips.example/watch?v=abc123' } });
    await handlers.checkForUpdates(undefined);
    await handlers.setAutomaticUpdateCheck(false);
    await handlers.setTestVersionsFirst(true);
    await handlers.setStartWithWindows(false);
    expect(calls).toEqual([
      ['runSongAction', { librarySongId: 'song_7', action: 'choose-audio' }],
      ['runPartyCopyAction', { partyListId: 'party_maya', librarySongId: 'song_7', action: 'replace-with-dancedance' }],
      ['setLayout', 'by-genre'],
      ['setAddonEnabled', { addonId: 'indie.tapes', isEnabled: false }],
      ['setAddonOption', { addonId: 'indie.tapes', optionId: 'media', value: 'audio' }],
      ['installAddon', { address: 'https://tapes.example.org', name: 'Indie Tapes', version: '1.0.0', author: 'hyperpad', options: [{ optionId: 'media', label: 'What to get', choices: [{ value: 'audio', label: 'Music only' }, { value: 'audio-and-video', label: 'Music and video' }], value: 'audio' }] }],
      ['lookUpGenerator', { address: 'http://127.0.0.1:7700', startCommand: 'C:/gen/start.cmd' }],
      ['makeSong', { musicId: 'file:abc', generatorId: 'dancedance:default', difficulties: ['Easy', 'Hard'], hasAgreedToMusicUpload: true }],
      ['makeSong', { musicId: 'file:neon', generatorId: 'stepcat.tap-forge', difficulties: ['Easy'], hasAgreedToMusicUpload: false, preselectionKey: 'link-1' }],
      ['dismissPreselectedSong', 'link-1'],
      ['answerLibraryChoice', { jobKey: 'job-1', choice: 'keep-library-song' }],
      ['findSongWithSource', { addonId: 'clip.songs', valuesByInputId: { link: 'https://clips.example/watch?v=abc123' } }],
      ['checkForUpdates'],
      ['setAutomaticUpdateCheck', false],
      ['setTestVersionsFirst', true],
      ['setStartWithWindows', false],
    ]);
  });

  it.each([
    ['runSongAction', { librarySongId: 'song_7', action: 'delete-everything' }],
    ['runSongAction', { librarySongId: 42, action: 'sync' }],
    ['runPartyCopyAction', { partyListId: 'party_maya', librarySongId: 'song_7', action: 'remove-from-game' }],
    ['runPartyCopyAction', { librarySongId: 'song_7', action: 'replace-with-dancedance' }],
    ['setLayout', 'C:\\Windows'],
    ['setBackgroundSync', 'yes'],
    ['setStartWithWindows', 'on'],
    ['setTestVersionsFirst', 1],
    ['useFoundGame', 'x'.repeat(5_000)],
    ['installAddon', null],
    ['installAddon', { address: 'https://tapes.example.org', name: 'Indie Tapes', version: '1.0.0', author: 'hyperpad' }],
    ['installAddon', { address: 'https://tapes.example.org', name: 'Indie Tapes', version: '1.0.0', author: 'hyperpad', options: Array.from({ length: 9 }, () => ({})) }],
    ['setAddonOption', { addonId: 'indie.tapes', optionId: 'media', value: 42 }],
    ['setAddonOption', 'media=audio'],
    ['removeMusicFolder', { path: 'C:\\' }],
    ['lookUpAddon', 'https://tapes.example.org'],
    ['lookUpGenerator', { address: 'http://127.0.0.1:7700', startCommand: 42 }],
    ['makeSong', { musicId: 'file:abc', generatorId: 'x', difficulties: ['Expert'], hasAgreedToMusicUpload: true }],
    ['makeSong', { musicId: 'file:abc', generatorId: 'x', difficulties: ['Easy'] }],
    ['makeSong', { musicId: 'file:abc', generatorId: 'x', difficulties: ['Easy'], hasAgreedToMusicUpload: false, preselectionKey: { wantedRequestId: 'wanted_7' } }],
    ['dismissPreselectedSong', 42],
    ['answerLibraryChoice', { jobKey: 'job-1', choice: 'keep-both' }],
    ['findSongWithSource', { addonId: 'clip.songs', valuesByInputId: { a: '1', b: '2', c: '3', d: '4' } }],
    ['installGenerator', { address: 'https://gen.example.org', name: 'G', version: '1', author: 'a', description: '', location: { kind: 'moon' }, difficulties: [], options: [], startCommand: null }],
  ] as const)('refuses %s with %j before it reaches the controller', async (methodName, argument) => {
    const { controller, calls } = buildRecordingController();
    const handlers = buildBridgeHandlers(controller);
    await expect(Promise.resolve().then(() => handlers[methodName](argument))).rejects.toThrow(InvalidBridgeArgumentError);
    expect(calls).toEqual([]);
  });
});
