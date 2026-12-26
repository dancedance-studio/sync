import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HttpRequestError, scanMusicLibrary, SongsFolderError } from '@dancedance/sync-core';
import { JsonFileStore } from './json-file-store';
import { MusicSourceRegistry } from './music-source-registry';
import { NodeFileUploadHttpClient } from './node-file-upload-http-client';
import { NodeHttpClient } from './node-http-client';
import { NodeMusicLibrary } from './node-music-library';
import { NodeSongsFolder } from './node-songs-folder';

let workFolder: string;
let songsFolderPath: string;
let musicSources: MusicSourceRegistry;
let songsFolder: NodeSongsFolder;
const convertedWav = new Uint8Array([82, 73, 70, 70]);

beforeEach(async () => {
  workFolder = await mkdtemp(path.join(os.tmpdir(), 'dancedance-sync-test-'));
  songsFolderPath = path.join(workFolder, 'Songs');
  await mkdir(songsFolderPath);
  musicSources = new MusicSourceRegistry();
  songsFolder = new NodeSongsFolder({ rootFolder: songsFolderPath, musicSources, convertMusicToWav: () => Promise.resolve(convertedWav) });
});

afterEach(async () => {
  await rm(workFolder, { recursive: true, force: true });
});

async function expectFailure(promise: Promise<unknown>, failure: SongsFolderError['failure']): Promise<void> {
  const error: unknown = await promise.then(() => null, (caught: unknown) => caught);
  expect(error).toBeInstanceOf(SongsFolderError);
  expect((error as SongsFolderError).failure).toBe(failure);
}

describe('NodeSongsFolder', () => {
  it('writes, lists, reads, renames and removes inside the Songs folder', async () => {
    await songsFolder.writeText({ path: ['superstep', 'Sorry', 'Sorry.ssc'], text: '#TITLE:Sorry;' });
    expect(await songsFolder.listEntries(['superstep'])).toEqual([{ name: 'Sorry', isFolder: true }]);
    expect(await songsFolder.readText(['superstep', 'Sorry', 'Sorry.ssc'])).toBe('#TITLE:Sorry;');
    expect(await songsFolder.readText(['superstep', 'Nope.ssc'])).toBeNull();
    expect(await songsFolder.listEntries(['Missing'])).toEqual([]);
    await songsFolder.rename({ from: ['superstep', 'Sorry'], to: ['Pop', 'Sorry'] });
    expect(await readFile(path.join(songsFolderPath, 'Pop', 'Sorry', 'Sorry.ssc'), 'utf8')).toBe('#TITLE:Sorry;');
    await songsFolder.removeFolder(['Pop', 'Sorry']);
    expect(await songsFolder.listEntries(['Pop'])).toEqual([]);
  });

  it('tells whether a file already has the same bytes', async () => {
    const banner = ['superstep', 'Sorry', 'banner.png'];
    await songsFolder.writeBytes({ path: banner, bytes: new Uint8Array([1, 2, 3]) });
    expect(await songsFolder.hasSameBytes({ path: banner, bytes: new Uint8Array([1, 2, 3]) })).toBe(true);
    expect(await songsFolder.hasSameBytes({ path: banner, bytes: new Uint8Array([1, 2, 4]) })).toBe(false);
    expect(await songsFolder.hasSameBytes({ path: ['superstep', 'Sorry', 'jacket.png'], bytes: new Uint8Array([1, 2, 3]) })).toBe(false);
  });

  it.each([[['..', 'outside.txt']], [['Pop', '..', '..', 'outside.txt']], [['C:\\Windows', 'x.txt']], [['Pop/../..', 'x.txt']], [['']]])('refuses %j, which would leave the Songs folder', async (songsPath) => {
    await expectFailure(songsFolder.writeText({ path: songsPath, text: 'x' }), 'no-permission');
  });

  it('never goes through a link or junction inside the Songs folder', async () => {
    const outside = path.join(workFolder, 'Documents');
    await mkdir(outside);
    await symlink(outside, path.join(songsFolderPath, 'Linked'), 'junction');
    await expectFailure(songsFolder.writeText({ path: ['Linked', 'x.txt'], text: 'x' }), 'no-permission');
    await expectFailure(songsFolder.removeFolder(['Linked']), 'no-permission');
  });

  it('never renames onto something that exists, and never removes the whole Songs folder', async () => {
    await songsFolder.writeText({ path: ['superstep', 'Sorry', 'a.ssc'], text: 'ours' });
    await songsFolder.writeText({ path: ['Pop', 'Sorry', 'b.ssc'], text: 'theirs' });
    await expectFailure(songsFolder.rename({ from: ['superstep', 'Sorry'], to: ['Pop', 'Sorry'] }), 'already-exists');
    expect(await songsFolder.readText(['Pop', 'Sorry', 'b.ssc'])).toBe('theirs');
    await expectFailure(songsFolder.removeFolder([]), 'no-permission');
  });

  it('copies ogg, mp3 and wav as they are, and converts other formats to WAV', async () => {
    const oggPath = path.join(workFolder, 'Cheap Thrills.OGG');
    const m4aPath = path.join(workFolder, 'Cheap Thrills.m4a');
    await writeFile(oggPath, 'OggS');
    await writeFile(m4aPath, 'ftypM4A');
    expect(await songsFolder.copyMusic({ sourceId: musicSources.register(oggPath), folder: ['superstep', 'Cheap Thrills'], baseName: 'music' })).toBe('music.ogg');
    expect(await songsFolder.copyMusic({ sourceId: musicSources.register(m4aPath), folder: ['superstep', 'Other'], baseName: 'music' })).toBe('music.wav');
    expect(new Uint8Array(await readFile(path.join(songsFolderPath, 'superstep', 'Other', 'music.wav')))).toEqual(convertedWav);
    await expectFailure(songsFolder.copyMusic({ sourceId: 'file:unknown', folder: ['superstep', 'X'], baseName: 'music' }), 'not-found');
  });
});

describe('NodeMusicLibrary', () => {
  it('finds audio files in nested folders, skips hidden folders and other files, and gives stable ids', async () => {
    const musicFolder = path.join(workFolder, 'Music');
    await mkdir(path.join(musicFolder, 'Sia', 'This Is Acting'), { recursive: true });
    await mkdir(path.join(musicFolder, '.cache'), { recursive: true });
    await writeFile(path.join(musicFolder, 'Sia', 'This Is Acting', 'Cheap Thrills.mp3'), 'x');
    await writeFile(path.join(musicFolder, 'Sia', 'cover.jpg'), 'x');
    await writeFile(path.join(musicFolder, '.cache', 'hidden.mp3'), 'x');
    const index = await scanMusicLibrary({ musicLibrary: new NodeMusicLibrary({ musicFolders: [musicFolder], musicSources }) });
    expect(index.fileCount).toBe(1);
    const [file] = index.filesByTitleKey.get('cheap thrills') ?? [];
    expect(file?.folderNames).toEqual(['Music', 'Sia', 'This Is Acting']);
    expect(file?.sourceId).toBe(new MusicSourceRegistry().register(path.join(musicFolder, 'Sia', 'This Is Acting', 'Cheap Thrills.mp3')));
  });
});

describe('NodeHttpClient', () => {
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    server = createServer((request, response) => {
      if (request.url === '/json') response.end(JSON.stringify({ isOk: true }));
      else if (request.url === '/big') response.end('x'.repeat(10_000));
      else if (request.url === '/slow') setTimeout(() => response.end('late'), 2_000);
      else if (request.url === '/redirect') response.writeHead(302, { Location: 'https://example.org/' }).end();
      else response.writeHead(404).end('{"message":"Not found."}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => { resolve(); }));
  });

  const client = new NodeHttpClient({ appVersion: '0.1.0' });
  const request = (pathName: string, overrides: { timeoutMilliseconds?: number; maxResponseBytes?: number } = {}) => ({ url: `${baseUrl}${pathName}`, method: 'GET' as const, timeoutMilliseconds: 1_000, maxResponseBytes: 1_000, ...overrides });

  it('returns JSON and statuses without throwing on 404', async () => {
    expect(await client.requestJson(request('/json'))).toEqual({ status: 200, body: { isOk: true } });
    expect(await client.requestJson(request('/missing'))).toEqual({ status: 404, body: { message: 'Not found.' } });
  });

  it.each([
    ['/big', 'too-large'],
    ['/slow', 'timeout'],
    ['/redirect', 'network'],
  ])('fails %s as %s', async (pathName, failure) => {
    const error: unknown = await client.requestText(request(pathName, { timeoutMilliseconds: 300 })).then(() => null, (caught: unknown) => caught);
    expect(error).toBeInstanceOf(HttpRequestError);
    expect((error as HttpRequestError).failure).toBe(failure);
  });
});

describe('NodeFileUploadHttpClient', () => {
  it('sends the file as the whole body with its type and size, and reads the answer as text', async () => {
    const received: { method: string | undefined; headers: Record<string, string | string[] | undefined>; body: Buffer }[] = [];
    const server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        received.push({ method: request.method, headers: request.headers, body: Buffer.concat(chunks) });
        response.end('Stored.');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const filePath = path.join(workFolder, 'night-drive.ogg');
      await writeFile(filePath, 'OggS-night-drive');
      const client = new NodeFileUploadHttpClient({ appVersion: '0.2.0', getSourceFilePath: (sourceId) => musicSources.getSource(sourceId)?.filePath ?? null });
      const url = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/api/sync/link-jobs/lj_2/audio`;
      const upload = { url, method: 'PUT' as const, headers: { Authorization: 'Bearer device-token-1' }, contentType: 'audio/ogg', timeoutMilliseconds: 5_000, maxResponseBytes: 1_000 };
      expect(await client.requestTextWithFileBody({ ...upload, sourceId: musicSources.register(filePath) })).toEqual({ status: 200, body: 'Stored.' });
      expect(received).toMatchObject([{ method: 'PUT', headers: { 'content-type': 'audio/ogg', 'content-length': '16', authorization: 'Bearer device-token-1', 'user-agent': 'DancedanceSync/0.2.0' } }]);
      expect(received[0]?.body.toString()).toBe('OggS-night-drive');
      const error: unknown = await client.requestTextWithFileBody({ ...upload, sourceId: 'file:unknown' }).then(() => null, (caught: unknown) => caught);
      expect(error).toBeInstanceOf(HttpRequestError);
      expect(received).toHaveLength(1);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => { resolve(); }));
    }
  });
});

describe('JsonFileStore', () => {
  it('saves, loads, and starts over from a file it cannot read, keeping that file aside', async () => {
    const filePath = path.join(workFolder, 'data', 'record.json');
    const store = new JsonFileStore<{ count: number }>({ filePath, buildDefault: () => ({ count: 0 }), parse: (value) => value as { count: number } });
    expect(await store.load()).toEqual({ count: 0 });
    await store.save({ count: 3 });
    expect(await store.load()).toEqual({ count: 3 });
    await writeFile(filePath, '{"count": 3');
    expect(await store.load()).toEqual({ count: 0 });
    expect(await readFile(`${filePath}.unreadable`, 'utf8')).toBe('{"count": 3');
  });
});
