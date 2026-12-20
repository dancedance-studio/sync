import { describe, expect, it } from 'vitest';
import { HttpRequestError, type HttpClient, type HttpRequest, type HttpResponse } from '@dancedance/sync-core';
import { DANCEDANCE_GENERATOR_ID, type GeneratorInstallPreview } from '@dancedance/sync-ui';
import { buildDefaultSettings, type DesktopSettings } from './desktop-settings';
import { GeneratorSettings, type StartCommandConfirmation } from './generator-settings';
import { LocalProgramStarter } from './local-program-starter';

const SITE_URL = 'https://superstep.example.com';
const DANCEDANCE_ADDRESS = `${SITE_URL}/api/generator`;
const MANIFEST_ANSWER = { protocol: 1, kind: 'generator', id: 'stepcat.tap-forge', name: 'Tap Forge', version: '1.2.0', author: '@stepcat', description: '', difficulties: ['Easy', 'Medium'], musicTypes: ['audio/ogg'], usesVideo: false, options: [] };

/** Manifests by address; every request is remembered with its headers. */
function buildManifestClient(manifestsByBaseUrl: Record<string, unknown>): { httpClient: HttpClient; requests: HttpRequest[] } {
  const requests: HttpRequest[] = [];
  const httpClient: HttpClient = {
    requestJson: (request) => {
      requests.push(request);
      const manifest = manifestsByBaseUrl[request.url.replace(/\/manifest\.json$/, '')];
      if (manifest === undefined) return Promise.reject(new HttpRequestError({ failure: 'network', message: 'offline' }));
      return Promise.resolve<HttpResponse<unknown>>({ status: 200, body: manifest });
    },
    requestText: () => Promise.reject(new Error('Not used.')),
    requestBytes: () => Promise.reject(new Error('Not used.')),
  };
  return { httpClient, requests };
}

function buildGeneratorSettings({ manifestsByBaseUrl = {}, isCommandAllowed = true, deviceToken = 'device-token-1', tokenBalance = 37, siteUrl = SITE_URL }: { manifestsByBaseUrl?: Record<string, unknown>; isCommandAllowed?: boolean; deviceToken?: string | null; tokenBalance?: number | null; siteUrl?: string } = {}) {
  const state: { settings: DesktopSettings; confirmations: StartCommandConfirmation[] } = { settings: buildDefaultSettings(), confirmations: [] };
  const { httpClient, requests } = buildManifestClient(manifestsByBaseUrl);
  const starter = new LocalProgramStarter({ ports: { startProgram: () => ({ stop: () => Promise.resolve(), hasExited: () => false }), isAnswering: () => Promise.resolve(true), getNowMilliseconds: () => 0, waitMilliseconds: () => Promise.resolve() } });
  const generatorSettings = new GeneratorSettings({
    httpClient, starter, siteUrl, getDeviceToken: () => deviceToken, getTokenBalance: () => tokenBalance, getSettings: () => state.settings, saveSettings: (settings) => { state.settings = settings; return Promise.resolve(); },
    confirmStartCommand: (confirmation) => { state.confirmations.push(confirmation); return Promise.resolve(isCommandAllowed); }, getNow: () => '2026-10-25T10:00:00.000Z',
  });
  return { state, requests, generatorSettings };
}

async function addGenerator({ generatorSettings, address, startCommand = null }: { generatorSettings: GeneratorSettings; address: string; startCommand?: string | null }): Promise<GeneratorInstallPreview> {
  const result = await generatorSettings.lookUpGenerator({ address, startCommand });
  if (result.kind !== 'found') throw new Error(result.message);
  await generatorSettings.installGenerator(result.generator);
  return result.generator;
}

describe('GeneratorSettings', () => {
  it('signs in to superstep’s own generator at the site address, and to no other generator', async () => {
    const { generatorSettings, requests } = buildGeneratorSettings({ manifestsByBaseUrl: { [DANCEDANCE_ADDRESS]: { ...MANIFEST_ANSWER, id: 'dancedance.generator' }, 'https://gen.example.org': MANIFEST_ANSWER } });
    await generatorSettings.loadDancedanceGenerator();
    await addGenerator({ generatorSettings, address: 'https://gen.example.org' });
    expect(requests.map((request) => [request.url, request.headers?.Authorization ?? null])).toEqual([[`${DANCEDANCE_ADDRESS}/manifest.json`, 'Bearer device-token-1'], ['https://gen.example.org/manifest.json', null]]);
    expect(generatorSettings.findJobGenerator(DANCEDANCE_ADDRESS)).toMatchObject({ isDancedance: true, signIn: { siteUrl: SITE_URL, deviceToken: 'device-token-1' }, generator: { manifest: { name: 'superstep generator' } } });
    expect(generatorSettings.findJobGenerator('https://gen.example.org')).toMatchObject({ isDancedance: false, signIn: null });
    expect(generatorSettings.buildDancedanceGeneratorView()).toMatchObject({ tokenCount: 37, difficulties: ['Easy', 'Medium'], musicUploadWarning: `Your music file will be sent to superstep (${DANCEDANCE_ADDRESS}).` });
  });

  it('still counts a job started at the site’s earlier address as superstep’s own, and asks about it at the current one', () => {
    const { generatorSettings } = buildGeneratorSettings({ siteUrl: 'https://superstep.gg' });
    expect(generatorSettings.findJobGenerator('https://dancedance.studio/api/generator')).toMatchObject({ isDancedance: true, signIn: { siteUrl: 'https://superstep.gg', deviceToken: 'device-token-1' }, generator: { baseUrl: 'https://superstep.gg/api/generator', manifest: { name: 'superstep generator' } } });
    expect(generatorSettings.findJobGenerator('https://superstep.gg/api/generator')).toMatchObject({ isDancedance: true });
  });

  it('refuses either of the site’s addresses as a community generator', async () => {
    const earlierAddress = 'https://dancedance.studio/api/generator';
    const { generatorSettings, state } = buildGeneratorSettings({ siteUrl: 'https://superstep.gg', manifestsByBaseUrl: { [earlierAddress]: MANIFEST_ANSWER } });
    expect(await generatorSettings.lookUpGenerator({ address: earlierAddress, startCommand: null })).toEqual({ kind: 'failed', message: 'This is superstep’s own generator. It is always there, at the top of Generators.' });
    expect(state.settings.generators).toEqual([]);
  });

  it('asks before the first superstep song and keeps the player’s agreement', async () => {
    const { generatorSettings, state } = buildGeneratorSettings({ manifestsByBaseUrl: { [DANCEDANCE_ADDRESS]: MANIFEST_ANSWER } });
    await expect(generatorSettings.getGeneratorForNewSong({ generatorId: DANCEDANCE_GENERATOR_ID, hasAgreedToMusicUpload: false })).rejects.toThrow('Agree to send your music to superstep first');
    const jobGenerator = await generatorSettings.getGeneratorForNewSong({ generatorId: DANCEDANCE_GENERATOR_ID, hasAgreedToMusicUpload: true });
    expect(state.settings.dancedanceMusicUploadConsentedAt).toBe('2026-10-25T10:00:00.000Z');
    expect(jobGenerator.generator.musicUploadConsentedAt).toBe('2026-10-25T10:00:00.000Z');
    expect(generatorSettings.buildDancedanceGeneratorView().musicUploadWarning).toBeNull();
  });

  it('refuses a superstep song with no tokens left', async () => {
    const { generatorSettings } = buildGeneratorSettings({ tokenBalance: 0, manifestsByBaseUrl: { [DANCEDANCE_ADDRESS]: MANIFEST_ANSWER } });
    expect(generatorSettings.buildDancedanceGeneratorView().tokenCount).toBe(0);
    await expect(generatorSettings.getGeneratorForNewSong({ generatorId: DANCEDANCE_GENERATOR_ID, hasAgreedToMusicUpload: true })).rejects.toThrow('You have no tokens left. Buy tokens on superstep, or pick a community generator.');
  });

  it('says superstep can’t be reached, or that the player must sign in, before making a superstep song', async () => {
    await expect(buildGeneratorSettings().generatorSettings.getGeneratorForNewSong({ generatorId: DANCEDANCE_GENERATOR_ID, hasAgreedToMusicUpload: true })).rejects.toThrow('superstep can’t be reached right now.');
    await expect(buildGeneratorSettings({ deviceToken: null }).generatorSettings.getGeneratorForNewSong({ generatorId: DANCEDANCE_GENERATOR_ID, hasAgreedToMusicUpload: true })).rejects.toThrow('Sign in to superstep first');
  });

  it('keeps the music upload consent of an internet generator from the moment it was added', async () => {
    const { generatorSettings, state } = buildGeneratorSettings({ manifestsByBaseUrl: { 'https://gen.example.org': MANIFEST_ANSWER, 'http://127.0.0.1:7700': { ...MANIFEST_ANSWER, id: 'home.steps' } } });
    await addGenerator({ generatorSettings, address: 'https://gen.example.org' });
    await addGenerator({ generatorSettings, address: 'http://127.0.0.1:7700' });
    expect(state.settings.generators.map((generator) => [generator.manifest.id, generator.musicUploadConsentedAt])).toEqual([['stepcat.tap-forge', '2026-10-25T10:00:00.000Z'], ['home.steps', null]]);
  });

  it('runs a start command only after the player allowed it in the app’s own dialog, and saves it with the generator', async () => {
    const { generatorSettings, state } = buildGeneratorSettings({ manifestsByBaseUrl: { 'http://127.0.0.1:7700': MANIFEST_ANSWER } });
    const preview = await addGenerator({ generatorSettings, address: 'http://127.0.0.1:7700', startCommand: 'C:/gen/start.cmd' });
    expect(state.confirmations).toEqual([{ address: 'http://127.0.0.1:7700', command: 'C:/gen/start.cmd', folder: 'C:/gen' }]);
    expect(preview.startCommand).toBe('C:/gen/start.cmd');
    expect(state.settings.startCommandsByBaseUrl).toEqual({ 'http://127.0.0.1:7700': 'C:/gen/start.cmd' });
    await generatorSettings.removeGenerator('stepcat.tap-forge');
    expect(state.settings.startCommandsByBaseUrl).toEqual({});
  });

  it('refuses a start command the player didn’t allow, or one for an address on the internet', async () => {
    const declined = buildGeneratorSettings({ isCommandAllowed: false, manifestsByBaseUrl: { 'http://127.0.0.1:7700': MANIFEST_ANSWER } });
    expect(await declined.generatorSettings.lookUpGenerator({ address: 'http://127.0.0.1:7700', startCommand: 'C:/gen/start.cmd' })).toEqual({ kind: 'failed', message: 'You didn’t allow Sync to run that command. Start the program yourself, or add it without a start command.' });
    const remote = buildGeneratorSettings({ manifestsByBaseUrl: { 'https://gen.example.org': MANIFEST_ANSWER } });
    expect(await remote.generatorSettings.lookUpGenerator({ address: 'https://gen.example.org', startCommand: 'calc.exe' })).toMatchObject({ kind: 'failed', message: 'A start command is only for a program on this computer, at http://127.0.0.1 or http://localhost.' });
    expect(remote.state.confirmations).toEqual([]);
  });

  it('points an addon’s address to the Addons section', async () => {
    const { generatorSettings } = buildGeneratorSettings({ manifestsByBaseUrl: { 'https://addon.example.org': { protocol: 1, kind: 'addon', id: 'indie.tapes', name: 'Indie Tapes', version: '1', author: 'a', provides: ['audio-links'] } } });
    expect(await generatorSettings.lookUpGenerator({ address: 'https://addon.example.org', startCommand: null })).toEqual({ kind: 'failed', message: 'This is an addon, not a generator. Add it under Addons instead.' });
  });

  it('changes a generator’s option only to a choice it declares', async () => {
    const options = [{ id: 'jumps', label: 'Jumps', kind: 'choice', choices: [{ value: 'few', label: 'Few' }, { value: 'many', label: 'Many' }], default: 'few' }];
    const { generatorSettings, state } = buildGeneratorSettings({ manifestsByBaseUrl: { 'http://127.0.0.1:7700': { ...MANIFEST_ANSWER, options } } });
    await addGenerator({ generatorSettings, address: 'http://127.0.0.1:7700' });
    await generatorSettings.setGeneratorOption({ generatorId: 'stepcat.tap-forge', optionId: 'jumps', value: 'many' });
    await generatorSettings.setGeneratorOption({ generatorId: 'stepcat.tap-forge', optionId: 'jumps', value: 'all-of-them' });
    expect(state.settings.generators[0]?.optionValues).toEqual({ jumps: 'many' });
  });
});
