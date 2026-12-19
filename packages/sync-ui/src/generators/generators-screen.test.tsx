import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FAKE_FOUND_MUSICS, FAKE_GENERATED_SONGS, FAKE_GENERATOR_JOBS, FAKE_GENERATOR_PREVIEW, FAKE_GENERATORS, FAKE_LINKS_TAB, FAKE_MUSIC_CHOICES, FAKE_SONG_SOURCE_TABS, FAKE_DANCEDANCE_GENERATOR } from '../fake-data/fake-sync-data';
import type { GeneratorJobView, GeneratorLookupResult, MakeSongResult, SongSourceSearchResult } from '../sync-ui-types';
import { DANCEDANCE_GENERATOR_ID } from '../views/build-generator-views';
import { GENERATOR_GETS, GENERATOR_NEVER_GETS } from './add-generator-dialog';
import { GeneratorsScreen, type GeneratorsScreenProps } from './generators-screen';
import { PlayOnWebsite } from './play-on-website';
import { WebsiteGeneratorsScreen } from './website-generators-screen';

const PICKED_FILE = { musicId: 'picked-file', title: 'my new song', artist: 'Unknown artist', sourceText: 'my_new_song.mp3', lengthText: '3:05', hasVideo: false };

function buildGeneratorsProps(overrides: Partial<GeneratorsScreenProps> = {}): GeneratorsScreenProps {
  return {
    dancedanceGenerator: FAKE_DANCEDANCE_GENERATOR, generators: FAKE_GENERATORS, jobs: [], generatedSongs: FAKE_GENERATED_SONGS, canUseStartCommand: true, linksTab: FAKE_LINKS_TAB, songSourceTabs: FAKE_SONG_SOURCE_TABS,
    onLookUpGenerator: vi.fn(() => Promise.resolve<GeneratorLookupResult>({ kind: 'found', generator: FAKE_GENERATOR_PREVIEW })), onAddGenerator: vi.fn(), onRemoveGenerator: vi.fn(), onSetGeneratorOption: vi.fn(),
    onChooseMusicFile: vi.fn(() => Promise.resolve(PICKED_FILE)), onSearchMusic: vi.fn(() => Promise.resolve(FAKE_MUSIC_CHOICES)),
    onFindSong: vi.fn(() => Promise.resolve<SongSourceSearchResult>({ kind: 'found', musics: [{ musicId: 'found', title: 'Low Tide', artist: 'Marla Quinn', sourceText: 'From Clip Songs', lengthText: '4:02', hasVideo: true }] })),
    onStopFindingSong: vi.fn(), onMakeSong: vi.fn(() => Promise.resolve<MakeSongResult>({ kind: 'started', jobKey: 'job-1' })), onCancelJob: vi.fn(), onAnswerLibraryChoice: vi.fn(), onDismissJob: vi.fn(), onFetchSongReport: vi.fn(() => Promise.resolve('Made with onsets.')),
    ...overrides,
  };
}

function renderGenerators(overrides: Partial<GeneratorsScreenProps> = {}): GeneratorsScreenProps {
  const props = buildGeneratorsProps(overrides);
  render(<GeneratorsScreen {...props} />);
  return props;
}

async function settle(action: () => void): Promise<void> {
  await act(async () => { action(); await Promise.resolve(); await Promise.resolve(); });
}

function lookUpGenerator(address: string): HTMLElement {
  fireEvent.click(screen.getByRole('button', { name: 'Add a generator' }));
  const dialog = screen.getByRole('dialog', { name: 'Add a generator' });
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Generator address' }), { target: { value: address } });
  return dialog;
}

async function goToSetupStep(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('button', { name: 'Make a song' }));
  await settle(() => { fireEvent.click(screen.getByRole('button', { name: 'Choose a file…' })); });
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  return screen.getByRole('dialog', { name: 'Pick the generator and difficulties' });
}

describe('GeneratorsScreen', () => {
  it('shows the superstep generator first, then the player’s own generators with where they run and their options', () => {
    const props = renderGenerators();
    expect(screen.getByRole('region', { name: 'superstep generator' }).textContent).toContain('Songs go to the library for everyone. Each song uses 1 token.');
    expect(screen.getByLabelText('You have 37 tokens')).toBeDefined();
    expect(screen.getByRole('article', { name: 'Tap Forge' }).textContent).toContain('On this computer');
    expect(screen.getByRole('article', { name: 'Groove Lab' }).textContent).toContain('On the internet:https://gen.grooveworks.example');
    fireEvent.click(within(screen.getByRole('group', { name: 'Jumps for Tap Forge' })).getByRole('button', { name: 'Many' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Groove Lab' }));
    expect(props.onSetGeneratorOption).toHaveBeenCalledWith({ generatorId: 'stepcat.tap-forge', optionId: 'jumps', value: 'many' });
    expect(props.onRemoveGenerator).toHaveBeenCalledWith('grooveworks.groove-lab');
  });

  it('marks the default generator 1 TOKEN with the logo, and “Your generators” FREE with green tiles and the agent row', () => {
    renderGenerators();
    const defaultCard = screen.getByRole('region', { name: 'superstep generator' });
    expect(defaultCard.textContent).toContain('Default');
    expect(within(defaultCard).getByText('1 TOKEN')).toBeDefined();
    expect(defaultCard.querySelector('.sv-sync-square-tile--neutral svg')).not.toBeNull();
    const yourGenerators = screen.getByRole('region', { name: 'Your generators' });
    expect(yourGenerators.textContent).toContain('Yours, or made by other people. Free. Only add ones you trust.');
    expect(screen.queryByText('Community generators')).toBeNull();
    const tapForge = screen.getByRole('article', { name: 'Tap Forge' });
    expect(within(tapForge).getByText('FREE')).toBeDefined();
    expect(tapForge.querySelector('.sv-sync-square-tile--generators')?.textContent).toBe('TF');
    expect(within(yourGenerators).getByText('Connect your own generator')).toBeDefined();
    expect(within(yourGenerators).getByText('One AI prompt connects yours · free on your computer')).toBeDefined();
    expect(within(yourGenerators).getByRole('link', { name: 'make-a-generator on GitHub' }).getAttribute('href')).toBe('https://github.com/dancedance-studio/sync/tree/main/.claude/skills/make-a-generator');
  });

  it('shows what an internet generator gets and warns that the music is sent there before adding it', async () => {
    const props = renderGenerators();
    const dialog = lookUpGenerator('https://gen.beatsmith.example');
    expect(within(dialog).queryByRole('textbox', { name: 'Start command' })).toBeNull();
    await settle(() => { fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' })); });
    const confirmDialog = screen.getByRole('dialog', { name: 'Add “Beatsmith”?' });
    const gets = within(within(confirmDialog).getByRole('group', { name: 'What this generator gets' })).getAllByRole('listitem').map((item) => item.textContent);
    expect(gets).toEqual([...GENERATOR_GETS, GENERATOR_NEVER_GETS]);
    expect(GENERATOR_GETS[1]).toBe('the song’s facts: title, artist, album, genre, length and the song’s video link.');
    expect(within(confirmDialog).getByRole('note').textContent).toBe('Your music file will be sent to https://gen.beatsmith.example.');
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Add' }));
    expect(props.onLookUpGenerator).toHaveBeenCalledWith({ address: 'https://gen.beatsmith.example', startCommand: null });
    expect(props.onAddGenerator).toHaveBeenCalledWith(FAKE_GENERATOR_PREVIEW);
  });

  it('offers the start command for a generator on this computer, and passes exactly what was typed', async () => {
    const localPreview = { ...FAKE_GENERATOR_PREVIEW, address: 'http://localhost:7700', location: { kind: 'this-computer' as const }, startCommand: 'C:/gen/start.cmd' };
    const props = renderGenerators({ onLookUpGenerator: vi.fn(() => Promise.resolve<GeneratorLookupResult>({ kind: 'found', generator: localPreview })) });
    const dialog = lookUpGenerator('http://localhost:7700');
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Start command' }), { target: { value: '  C:/gen/start.cmd ' } });
    await settle(() => { fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' })); });
    expect(props.onLookUpGenerator).toHaveBeenCalledWith({ address: 'http://localhost:7700', startCommand: 'C:/gen/start.cmd' });
    const confirmDialog = screen.getByRole('dialog', { name: 'Add “Beatsmith”?' });
    expect(confirmDialog.textContent).toContain('It runs on this computer. Your music file stays here.');
    expect(confirmDialog.textContent).toContain('Sync starts it with C:/gen/start.cmd');
  });

  it('shows the section a pasted address belongs in, as the lookup says', async () => {
    renderGenerators({ onLookUpGenerator: () => Promise.resolve({ kind: 'failed', message: 'This is an addon, not a generator. Add it under Addons instead.' }) });
    const dialog = lookUpGenerator('https://addon.example.org');
    await settle(() => { fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' })); });
    expect(within(dialog).getByRole('alert').textContent).toBe('This is an addon, not a generator. Add it under Addons instead.');
  });

  it('makes a song with superstep’s generator by default, for a token, asking only for difficulties it makes', async () => {
    const props = renderGenerators({ dancedanceGenerator: { ...FAKE_DANCEDANCE_GENERATOR, musicUploadWarning: null } });
    const setupDialog = await goToSetupStep();
    expect(within(setupDialog).getByRole('radio', { name: /superstep generator/ })).toHaveProperty('checked', true);
    expect(within(setupDialog).getAllByRole('checkbox').map((checkbox) => checkbox.parentElement?.textContent)).toEqual(['BBeginner', 'EEasy', 'MMedium', 'HHard', 'CChallenge']);
    fireEvent.click(within(setupDialog).getByRole('checkbox', { name: /Medium/ }));
    await settle(() => { fireEvent.click(within(setupDialog).getByRole('button', { name: 'Make the steps · 1 token' })); });
    expect(props.onMakeSong).toHaveBeenCalledWith({ musicId: 'picked-file', generatorId: DANCEDANCE_GENERATOR_ID, difficulties: ['Easy', 'Hard'], hasAgreedToMusicUpload: false });
    expect(screen.getByRole('dialog', { name: 'Making the steps' })).toBeDefined();
  });

  it('shows the player’s tokens, and with none left, says so and won’t make a superstep song', async () => {
    const props = renderGenerators({ dancedanceGenerator: { ...FAKE_DANCEDANCE_GENERATOR, tokenCount: 0, musicUploadWarning: null } });
    const setupDialog = await goToSetupStep();
    expect(within(setupDialog).getByRole('radio', { name: /superstep generator/ }).closest('label')?.textContent).toContain('you have 0 tokens');
    expect(within(setupDialog).getByRole('alert').textContent).toContain('You’re out of tokens.');
    expect(within(setupDialog).getByRole('link', { name: 'Buy tokens' }).getAttribute('href')).toBe('#tokens');
    expect(within(setupDialog).getByRole('button', { name: 'Make the steps · 1 token' })).toHaveProperty('disabled', true);
    fireEvent.click(within(setupDialog).getByRole('radio', { name: /Tap Forge/ }));
    expect(within(setupDialog).getByRole('button', { name: 'Make the steps' })).toHaveProperty('disabled', false);
    expect(props.onMakeSong).not.toHaveBeenCalled();
  });

  it('warns before the music goes to a generator on the internet, and keeps only difficulties it makes', async () => {
    const props = renderGenerators();
    const setupDialog = await goToSetupStep();
    fireEvent.click(within(setupDialog).getByRole('radio', { name: /Tap Forge/ }));
    expect(within(setupDialog).getAllByRole('checkbox')).toHaveLength(3);
    expect(within(setupDialog).queryByRole('note')).toBeNull();
    fireEvent.click(within(setupDialog).getByRole('radio', { name: /Groove Lab/ }));
    expect(within(setupDialog).getByRole('note').textContent).toBe('Your music file will be sent to https://gen.grooveworks.example.');
    await settle(() => { fireEvent.click(within(setupDialog).getByRole('button', { name: 'Make the steps' })); });
    expect(props.onMakeSong).toHaveBeenCalledWith({ musicId: 'picked-file', generatorId: 'grooveworks.groove-lab', difficulties: ['Easy', 'Medium', 'Hard'], hasAgreedToMusicUpload: true });
  });

  it('refuses to start without a difficulty, and shows why a song couldn’t start', async () => {
    const props = renderGenerators({ onMakeSong: vi.fn(() => Promise.resolve<MakeSongResult>({ kind: 'failed', message: 'Tap Forge doesn’t take audio/mp4 files. Pick an mp3, ogg or wav file.' })) });
    const setupDialog = await goToSetupStep();
    fireEvent.click(within(setupDialog).getByRole('radio', { name: /Tap Forge/ }));
    for (const checkbox of within(setupDialog).getAllByRole('checkbox')) fireEvent.click(checkbox);
    expect(within(setupDialog).getByRole('alert').textContent).toBe('Pick at least one difficulty.');
    expect(within(setupDialog).getByRole('button', { name: 'Make the steps' })).toHaveProperty('disabled', true);
    fireEvent.click(within(setupDialog).getByRole('checkbox', { name: /Easy/ }));
    await settle(() => { fireEvent.click(within(setupDialog).getByRole('button', { name: 'Make the steps' })); });
    expect(props.onMakeSong).toHaveBeenCalledTimes(1);
    expect(within(setupDialog).getByRole('alert').textContent).toContain('Pick an mp3, ogg or wav file.');
  });

  it('picks music from the music folders by searching them', async () => {
    const props = renderGenerators();
    fireEvent.click(screen.getByRole('button', { name: 'Make a song' }));
    fireEvent.click(screen.getByRole('tab', { name: 'My music folders' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search your music folders' }), { target: { value: 'night' } });
    await settle(() => { fireEvent.click(screen.getByRole('button', { name: 'Search' })); });
    expect(props.onSearchMusic).toHaveBeenCalledWith('night');
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Music in your folders' })).getByRole('radio', { name: /Paper Planes Club/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('dialog', { name: 'Pick the generator and difficulties' }).textContent).toContain('Music: Paper Planes Club · Sora Vega');
  });

  it('draws a search addon’s tab from its search fields, goes straight to “Is this the song?” for one song, and Pick another goes back to the field', async () => {
    const props = renderGenerators();
    fireEvent.click(screen.getByRole('button', { name: 'Make a song' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Clip Songs' }));
    expect(screen.queryByRole('textbox', { name: 'Song link' })).toBeNull();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), { target: { value: 'low tide' } });
    expect(screen.getByText('Clip Songs sees what you type.')).toBeDefined();
    await settle(() => { fireEvent.click(screen.getByRole('button', { name: 'Find the song' })); });
    expect(props.onFindSong).toHaveBeenCalledWith({ addonId: 'clip-songs', valuesByInputId: { search: 'low tide' } });
    expect(screen.queryByRole('radiogroup', { name: 'Music found' })).toBeNull();
    expect(screen.getByRole('group', { name: 'Is this the song?' }).textContent).toContain('Low Tide · Marla Quinn · From Clip Songs');
    expect(screen.getByRole('button', { name: 'Next' })).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: 'Pick another' }));
    const searchField = screen.getByRole('searchbox', { name: 'Search' });
    expect(screen.queryByRole('group', { name: 'Is this the song?' })).toBeNull();
    expect(screen.queryByRole('radiogroup', { name: 'Music found' })).toBeNull();
    expect(searchField).toHaveProperty('value', 'low tide');
    expect(document.activeElement).toBe(searchField);
    await settle(() => { fireEvent.click(screen.getByRole('button', { name: 'Find the song' })); });
    fireEvent.click(screen.getByRole('button', { name: 'Yes, use it' }));
    expect(screen.getByRole('dialog', { name: 'Pick the generator and difficulties' }).textContent).toContain('Low Tide · Marla Quinn');
  });

  it('lets the player pick one of the songs a song source found, check it, or pick another', async () => {
    renderGenerators({ onFindSong: vi.fn(() => Promise.resolve<SongSourceSearchResult>({ kind: 'found', musics: FAKE_FOUND_MUSICS })) });
    fireEvent.click(screen.getByRole('button', { name: 'Make a song' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Clip Songs' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), { target: { value: 'night drive' } });
    await settle(() => { fireEvent.click(screen.getByRole('button', { name: 'Find the song' })); });
    const found = screen.getByRole('radiogroup', { name: 'Music found' });
    expect(within(found).getAllByRole('radio')).toHaveLength(3);
    fireEvent.click(within(found).getByRole('radio', { name: /Night Drive \(Live\)/ }));
    expect(screen.queryByRole('radiogroup', { name: 'Music found' })).toBeNull();
    expect(screen.getByRole('group', { name: 'Is this the song?' }).textContent).toContain('Night Drive (Live) · Lumen Park');
    fireEvent.click(screen.getByRole('button', { name: 'Pick another' }));
    expect(within(screen.getByRole('radiogroup', { name: 'Music found' })).getAllByRole('radio').map((radio) => (radio as HTMLInputElement).checked)).toEqual([false, false, false]);
  });

  it('shows the song source’s own sentence when it finds nothing, under the field it names when the input is refused', async () => {
    renderGenerators({ onFindSong: vi.fn(() => Promise.resolve<SongSourceSearchResult>({ kind: 'invalid-input', inputId: 'search', message: 'Make it shorter: at most 200 characters.' })) });
    fireEvent.click(screen.getByRole('button', { name: 'Make a song' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Clip Songs' }));
    await settle(() => { fireEvent.click(screen.getByRole('button', { name: 'Find the song' })); });
    expect(screen.getByRole('alert').textContent).toBe('Type what to search for.');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), { target: { value: 'low tide' } });
    await settle(() => { fireEvent.click(screen.getByRole('button', { name: 'Find the song' })); });
    expect(screen.getByRole('searchbox', { name: 'Search' }).getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toBe('Make it shorter: at most 200 characters.');
  });

  it('shows a job’s stage and lets the player cancel it, or answer the library question', () => {
    const props = renderGenerators({ jobs: FAKE_GENERATOR_JOBS });
    const workingJob = screen.getByRole('listitem', { name: 'Night Drive' });
    expect(workingJob.textContent).toContain('Placing the steps');
    expect(within(workingJob).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('45');
    fireEvent.click(within(workingJob).getByRole('button', { name: 'Cancel Night Drive' }));
    const choiceJob = screen.getByRole('listitem', { name: 'Low Tide' });
    fireEvent.click(within(choiceJob).getByRole('button', { name: 'Use generated' }));
    expect(props.onCancelJob).toHaveBeenCalledWith('job-night-drive');
    expect(props.onAnswerLibraryChoice).toHaveBeenCalledWith({ jobKey: 'job-low-tide', choice: 'keep-generated-song' });
  });

  it('shows the sentence when the generator can’t stop the job', () => {
    const job: GeneratorJobView = { ...FAKE_GENERATOR_JOBS[0] as GeneratorJobView, message: 'superstep generator couldn’t stop this song: it is already being made.' };
    renderGenerators({ jobs: [job] });
    expect(screen.getByRole('listitem', { name: 'Night Drive' }).textContent).toContain('couldn’t stop this song: it is already being made.');
  });

  it('shows how a generated song was made, as plain text', async () => {
    const props = renderGenerators();
    await settle(() => { fireEvent.click(within(screen.getByRole('listitem', { name: 'Paper Planes Club' })).getByRole('button', { name: 'How it was made' })); });
    expect(props.onFetchSongReport).toHaveBeenCalledWith('song:paper planes club');
    expect(screen.getByLabelText('How Paper Planes Club was made').textContent).toBe('Made with onsets.');
  });

  it('says under How it was made where the music came from, even when the generator sent no report', async () => {
    const props = renderGenerators();
    const skyRails = screen.getByRole('listitem', { name: 'Sky Rails' });
    await settle(() => { fireEvent.click(within(skyRails).getByRole('button', { name: 'How it was made' })); });
    expect(screen.getByLabelText('How Sky Rails was made').textContent).toBe('Music from Open Audio Links: https://clips.example/watch?v=abc123');
    expect(props.onFetchSongReport).not.toHaveBeenCalled();
  });

  it('says where a finished superstep song went', async () => {
    const doneJob: GeneratorJobView = { jobKey: 'job-1', songTitle: 'my new song', songArtist: 'Unknown artist', generatorName: 'superstep generator', isDancedance: true, state: 'done', stageText: 'Done', progressPercent: null, message: null, libraryChoiceQuestion: null, doneText: 'Added to the library. It comes to your game, with your music, on your next sync.' };
    renderGenerators({ jobs: [doneJob], dancedanceGenerator: { ...FAKE_DANCEDANCE_GENERATOR, musicUploadWarning: null } });
    const setupDialog = await goToSetupStep();
    await settle(() => { fireEvent.click(within(setupDialog).getByRole('button', { name: 'Make the steps · 1 token' })); });
    expect(screen.getByRole('dialog', { name: 'Your song is ready' }).textContent).toContain('Added to the library.');
  });
});

describe('Make a song from a link', () => {
  const OPEN_AUDIO_LINKS_FIELD = { addonId: 'open.audio-links', inputId: 'link', sites: ['clips.example', 'media.example.org'] };
  const REEL_LINKS_FIELD = { addonId: 'reel.links', inputId: 'reel', sites: ['media.example.org', 'reels.example'] };
  const LINKS_TAB = { linkFields: [OPEN_AUDIO_LINKS_FIELD], sites: ['clips.example', 'media.example.org'] };
  const TWO_LINK_ADDONS_TAB = { linkFields: [OPEN_AUDIO_LINKS_FIELD, REEL_LINKS_FIELD], sites: ['clips.example', 'media.example.org', 'reels.example'] };
  const SONG_SCOUT_TAB = { addonId: 'song.scout', name: 'Song Scout', inputs: [{ id: 'title', kind: 'search', label: 'Title', placeholder: null }] } as const;
  const LINK_FOUND_MUSICS = [
    { musicId: 'found:night-drive', title: 'Night Drive', artist: 'Lumen Park', sourceText: 'From Open Audio Links', lengthText: '3:28', hasVideo: true },
    { musicId: 'found:night-drive-live', title: 'Night Drive (Live)', artist: 'Lumen Park', sourceText: 'From Open Audio Links', lengthText: '4:58', hasVideo: false },
  ];

  it('are real tabs, My files, My music folders, Links, then each search addon: the arrow keys, Home and End move the selection and the focus', () => {
    renderGenerators({ linksTab: LINKS_TAB, songSourceTabs: [SONG_SCOUT_TAB] });
    fireEvent.click(screen.getByRole('button', { name: 'Make a song' }));
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['My files', 'My music folders', 'Links', 'Song Scout']);
    const myFiles = screen.getByRole('tab', { name: 'My files' });
    myFiles.focus();
    fireEvent.keyDown(myFiles, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'My music folders' }));
    expect(screen.getByRole('tab', { name: 'My music folders' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'Links' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('textbox', { name: 'Song link' })).toBeDefined();
    fireEvent.keyDown(document.activeElement as Element, { key: 'End' });
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Song Scout' }));
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(myFiles);
    fireEvent.keyDown(myFiles, { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { name: 'Song Scout' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(document.activeElement as Element, { key: 'Home' });
    expect(myFiles.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(myFiles.id);
  });

  it('switch to My files, quietly, when the last link addon is turned off while Links is open, and stop asking it', async () => {
    const props = buildGeneratorsProps({ linksTab: LINKS_TAB, onFindSong: vi.fn(() => new Promise<SongSourceSearchResult>(() => undefined)) });
    const { rerender } = render(<GeneratorsScreen {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Make a song' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Links' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Song link' }), { target: { value: 'https://clips.example/watch?v=abc123' } });
    await settle(() => { fireEvent.click(screen.getByRole('button', { name: 'Find the song' })); });
    screen.getByRole('button', { name: 'Stop' }).focus();
    rerender(<GeneratorsScreen {...props} linksTab={null} />);
    expect(screen.queryByRole('tab', { name: 'Links' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'My files' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('button', { name: 'Choose a file…' })).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(props.onStopFindingSong).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'My files' }));
    rerender(<GeneratorsScreen {...props} />);
    expect(screen.getByRole('tab', { name: 'My files' }).getAttribute('aria-selected')).toBe('true');
  });

  function openLinksTab(overrides: Partial<GeneratorsScreenProps> = {}): GeneratorsScreenProps {
    const props = renderGenerators({ linksTab: LINKS_TAB, songSourceTabs: [SONG_SCOUT_TAB], ...overrides });
    fireEvent.click(screen.getByRole('button', { name: 'Make a song' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Links' }));
    return props;
  }

  async function findSongFromLink(link = 'https://clips.example/watch?v=abc123'): Promise<void> {
    fireEvent.change(screen.getByRole('textbox', { name: 'Song link' }), { target: { value: link } });
    await settle(() => { fireEvent.click(screen.getByRole('button', { name: 'Find the song' })); });
  }

  it('has one Song link field that names every link addon’s sites, and says the link addon sees the link', () => {
    openLinksTab({ linksTab: TWO_LINK_ADDONS_TAB });
    const linkField = screen.getByRole('textbox', { name: 'Song link' });
    expect(linkField.getAttribute('type')).toBe('url');
    expect(linkField.getAttribute('placeholder')).toBe('https://…');
    expect(screen.getByText('Works with clips.example, media.example.org and reels.example links.').id).toBe(linkField.getAttribute('aria-describedby'));
    expect(screen.getByText('Your link addon sees the link.').querySelector('svg')).not.toBeNull();
    expect(screen.queryByText(/Open Audio Links|Reel Links/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Next' })).toHaveProperty('disabled', true);
  });

  it.each([
    ['https://other.example.net/watch?v=abc123', 'That site isn’t allowed here. Use a clips.example, media.example.org or reels.example link.'],
    ['https://clips.example.other.example/watch?v=abc123', 'That site isn’t allowed here. Use a clips.example, media.example.org or reels.example link.'],
    ['http://clips.example/watch?v=abc123', 'Paste a link that starts with https://'],
    ['ftp://reels.example/watch?v=abc123', 'Paste a link that starts with https://'],
  ])('refuses %s against every link addon’s sites, keeps the text and focuses it, and never asks an addon', async (link, message) => {
    const props = openLinksTab({ linksTab: TWO_LINK_ADDONS_TAB });
    await findSongFromLink(link);
    const linkField = screen.getByRole('textbox', { name: 'Song link' });
    expect(screen.getByRole('alert').textContent).toBe(message);
    expect(linkField).toHaveProperty('value', link);
    expect(linkField.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(linkField);
    expect(props.onFindSong).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Next' })).toHaveProperty('disabled', true);
    fireEvent.change(linkField, { target: { value: `${link}/` } });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('hands the link to the first link addon whose sites take its host, and shows the link’s site as where the song comes from', async () => {
    const onFindSong = vi.fn(() => Promise.resolve<SongSourceSearchResult>({ kind: 'found', musics: LINK_FOUND_MUSICS.slice(0, 1) }));
    openLinksTab({ linksTab: TWO_LINK_ADDONS_TAB, onFindSong });
    await findSongFromLink('https://www.reels.example/v/night-drive');
    expect(onFindSong).toHaveBeenLastCalledWith({ addonId: 'reel.links', valuesByInputId: { reel: 'https://www.reels.example/v/night-drive' } });
    expect(screen.getByRole('group', { name: 'Is this the song?' }).textContent).toContain('Night Drive · Lumen Park · reels.example · 3:28');
    fireEvent.click(screen.getByRole('button', { name: 'Pick another' }));
    await findSongFromLink('https://media.example.org/v/night-drive');
    expect(onFindSong).toHaveBeenLastCalledWith({ addonId: 'open.audio-links', valuesByInputId: { link: 'https://media.example.org/v/night-drive' } });
    expect(screen.getByRole('group', { name: 'Is this the song?' }).textContent).toContain('Night Drive · Lumen Park · media.example.org · 3:28');
  });

  it('shows the addon’s own refusal of a link under the Song link field', async () => {
    openLinksTab({ onFindSong: vi.fn(() => Promise.resolve<SongSourceSearchResult>({ kind: 'invalid-input', inputId: 'link', message: 'Paste the link without a user name or password in it.' })) });
    await findSongFromLink();
    const linkField = screen.getByRole('textbox', { name: 'Song link' });
    expect(screen.getByRole('alert').textContent).toBe('Paste the link without a user name or password in it.');
    expect(linkField.getAttribute('aria-invalid')).toBe('true');
  });

  it('asks the link addon with the loader and Stop, lists what it found with Video too, checks it, then makes the song', async () => {
    let answer: (result: SongSourceSearchResult) => void = () => undefined;
    let finishPreparing: (result: MakeSongResult) => void = () => undefined;
    const props = openLinksTab({
      onFindSong: vi.fn(() => new Promise<SongSourceSearchResult>((resolve) => { answer = resolve; })),
      onMakeSong: vi.fn(() => new Promise<MakeSongResult>((resolve) => { finishPreparing = resolve; })),
    });
    await findSongFromLink(' https://clips.example/watch?v=abc123 ');
    expect(props.onFindSong).toHaveBeenCalledWith({ addonId: 'open.audio-links', valuesByInputId: { link: 'https://clips.example/watch?v=abc123' } });
    expect(within(screen.getByRole('dialog', { name: 'Pick the music' })).getByRole('status').textContent).toBe('Asking your link addon…');
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(props.onStopFindingSong).toHaveBeenCalledTimes(1);
    await settle(() => { answer({ kind: 'found', musics: LINK_FOUND_MUSICS }); });
    const found = screen.getByRole('radiogroup', { name: 'Music found' });
    const firstChoice = within(found).getAllByRole('radio')[0]?.closest('label');
    expect(firstChoice?.textContent).toBe('Night Drive · Lumen Parkclips.example · 3:28Video too');
    expect(within(found).getAllByText('Video too')).toHaveLength(1);
    fireEvent.click(within(found).getByRole('radio', { name: /Night Drive · Lumen Park/ }));
    expect(screen.getByRole('group', { name: 'Is this the song?' }).textContent).toContain('Night Drive · Lumen Park · clips.example · 3:28 · video too');
    fireEvent.click(screen.getByRole('button', { name: 'Yes, use it' }));
    const setupDialog = screen.getByRole('dialog', { name: 'Pick the generator and difficulties' });
    expect(setupDialog.textContent).toContain('Music: Night Drive · Lumen Park');
    fireEvent.click(within(setupDialog).getByRole('radio', { name: /Groove Lab/ }));
    expect(setupDialog.textContent).toContain('Your music file will be sent to');
    await settle(() => { fireEvent.click(within(setupDialog).getByRole('button', { name: 'Make the steps' })); });
    expect(within(setupDialog).getByRole('status').textContent).toBe('Getting the music ready…');
    expect(props.onMakeSong).toHaveBeenCalledWith({ musicId: 'found:night-drive', generatorId: 'grooveworks.groove-lab', difficulties: ['Easy', 'Medium', 'Hard'], hasAgreedToMusicUpload: true });
    await settle(() => { finishPreparing({ kind: 'started', jobKey: 'job-1' }); });
    expect(screen.getByRole('dialog', { name: 'Making the steps' }).textContent).toContain('Night Drive · Lumen Park');
  });

  it('says the link addon didn’t find this song as a MISS with Try again, with the addon’s own reason', async () => {
    const onFindSong = vi.fn(() => Promise.resolve<SongSourceSearchResult>({ kind: 'not-found', message: 'That clip is private.' }));
    openLinksTab({ onFindSong });
    await findSongFromLink();
    const miss = screen.getByRole('alert');
    expect(miss.textContent).toBe('MISSYour link addon didn’t find this song. That clip is private.Try again');
    expect(screen.queryByRole('dialog', { name: /didn’t find/ })).toBeNull();
    await settle(() => { fireEvent.click(within(miss).getByRole('button', { name: 'Try again' })); });
    expect(onFindSong).toHaveBeenCalledTimes(2);
  });

  it('says the link addon isn’t answering as a MISS with Try again, and asks it again', async () => {
    const onFindSong = vi.fn()
      .mockResolvedValueOnce({ kind: 'not-answering', message: 'Open Audio Links is taking too long to answer. Try again in a few minutes.' })
      .mockResolvedValueOnce({ kind: 'found', musics: LINK_FOUND_MUSICS });
    openLinksTab({ onFindSong });
    await findSongFromLink();
    const miss = screen.getByRole('alert');
    expect(miss.textContent).toBe('MISSYour link addon isn’t answering.Try again');
    await settle(() => { fireEvent.click(within(miss).getByRole('button', { name: 'Try again' })); });
    expect(onFindSong).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('radiogroup', { name: 'Music found' })).toBeDefined();
  });

  it('shows an addon with a link field and a search field in both places: its link in Links, its search in its own tab', async () => {
    const props = renderGenerators();
    fireEvent.click(screen.getByRole('button', { name: 'Make a song' }));
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['My files', 'My music folders', 'Links', 'Clip Songs']);
    fireEvent.click(screen.getByRole('tab', { name: 'Links' }));
    await findSongFromLink('https://media.example.org/watch?v=abc123');
    expect(props.onFindSong).toHaveBeenLastCalledWith({ addonId: 'clip-songs', valuesByInputId: { link: 'https://media.example.org/watch?v=abc123' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Clip Songs' }));
    expect(screen.queryByRole('textbox', { name: 'Song link' })).toBeNull();
    expect(screen.getByRole('searchbox', { name: 'Search' })).toBeDefined();
  });

  it('has no Links tab without a link addon that is on', () => {
    renderGenerators({ linksTab: null, songSourceTabs: [SONG_SCOUT_TAB] });
    fireEvent.click(screen.getByRole('button', { name: 'Make a song' }));
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['My files', 'My music folders', 'Song Scout']);
    expect(screen.queryByText(/get an addon/i)).toBeNull();
  });
});

describe('GeneratorsScreen with a preselected song', () => {
  const PRESELECTED_SONG = { preselectionKey: 'link-1', title: 'Neon Rain', artist: 'Kaito & Mio' };
  const NEON_RAIN = { musicId: 'file:neon', title: 'Neon Rain', artist: 'Kaito & Mio', sourceText: 'Music\\Neon Rain.mp3', lengthText: '3:40', hasVideo: false };

  it('opens Make a song at once, searches the music folders for it, picks the only match, and keeps the preselection with the job', async () => {
    const onSearchMusic = vi.fn(() => Promise.resolve([NEON_RAIN]));
    let props: GeneratorsScreenProps | undefined;
    await settle(() => { props = renderGenerators({ preselectedSong: PRESELECTED_SONG, onSearchMusic, onDismissPreselectedSong: vi.fn() }); });
    const dialog = screen.getByRole('dialog', { name: 'Pick the music' });
    expect(dialog.textContent).toContain('Making Neon Rain · Kaito & Mio. Pick your copy of its music.');
    expect(within(dialog).getByRole('tab', { name: 'My music folders' }).getAttribute('aria-selected')).toBe('true');
    expect(within(dialog).getByRole('searchbox', { name: 'Search your music folders' })).toHaveProperty('value', 'Neon Rain Kaito & Mio');
    expect(onSearchMusic).toHaveBeenCalledWith('Neon Rain Kaito & Mio');
    expect(within(dialog).getByRole('radio', { name: /Neon Rain/ })).toHaveProperty('checked', true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    const setupDialog = screen.getByRole('dialog', { name: 'Pick the generator and difficulties' });
    fireEvent.click(within(setupDialog).getByRole('radio', { name: /Tap Forge/ }));
    await settle(() => { fireEvent.click(within(setupDialog).getByRole('button', { name: 'Make the steps' })); });
    expect(props?.onMakeSong).toHaveBeenCalledWith({ musicId: 'file:neon', generatorId: 'stepcat.tap-forge', difficulties: ['Easy', 'Medium', 'Hard'], hasAgreedToMusicUpload: false, preselectionKey: 'link-1' });
    expect(props?.onDismissPreselectedSong).not.toHaveBeenCalled();
  });

  it('searches by the title alone when no file has the artist, and lets the player pick among several', async () => {
    const onSearchMusic = vi.fn((query: string) => Promise.resolve(query === 'Neon Rain' ? FAKE_MUSIC_CHOICES : []));
    await settle(() => { renderGenerators({ preselectedSong: PRESELECTED_SONG, onSearchMusic }); });
    expect(onSearchMusic.mock.calls).toEqual([['Neon Rain Kaito & Mio'], ['Neon Rain']]);
    expect(screen.getByRole('searchbox', { name: 'Search your music folders' })).toHaveProperty('value', 'Neon Rain');
    expect(within(screen.getByRole('radiogroup', { name: 'Music in your folders' })).getAllByRole('radio')).toHaveLength(FAKE_MUSIC_CHOICES.length);
    expect(screen.getByRole('button', { name: 'Next' })).toHaveProperty('disabled', true);
  });

  it('forgets the preselection when the player closes Make a song', async () => {
    const onDismissPreselectedSong = vi.fn();
    await settle(() => { renderGenerators({ preselectedSong: PRESELECTED_SONG, onDismissPreselectedSong }); });
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Pick the music' })).getByRole('button', { name: 'Cancel' }));
    expect(onDismissPreselectedSong).toHaveBeenCalledWith('link-1');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('without a generator of their own, says to add one first, and still opens Make a song with the song when asked', async () => {
    const onDismissPreselectedSong = vi.fn();
    renderGenerators({ generators: [], preselectedSong: PRESELECTED_SONG, onDismissPreselectedSong });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('To make Neon Rain · Kaito & Mio for free, you need a generator of your own. Use Add a generator first, then Make a song. Or make it now with the superstep generator for 1 token.Not now');
    await settle(() => { fireEvent.click(screen.getByRole('button', { name: 'Make a song' })); });
    expect(screen.getByRole('dialog', { name: 'Pick the music' }).textContent).toContain('Making Neon Rain · Kaito & Mio.');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onDismissPreselectedSong).toHaveBeenCalledWith('link-1');
  });

  it('lets the player put the note away', () => {
    const onDismissPreselectedSong = vi.fn();
    renderGenerators({ generators: [], preselectedSong: PRESELECTED_SONG, onDismissPreselectedSong });
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(onDismissPreselectedSong).toHaveBeenCalledWith('link-1');
  });
});

describe('Play on the website', () => {
  const pairingActions = { playPageHref: 'https://dancedance.studio/play', onStartPairing: vi.fn(), onForgetPairedBrowsers: vi.fn() };

  it('pairs a browser from a button, then shows the code to type on the Play page', () => {
    const { rerender } = render(<PlayOnWebsite pairing={{ bridgeAddress: 'http://127.0.0.1:47821', code: null, pairedBrowserCount: 0 }} {...pairingActions} />);
    expect(screen.queryByRole('button', { name: 'Forget paired browsers' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Pair a browser' }));
    expect(pairingActions.onStartPairing).toHaveBeenCalled();
    rerender(<PlayOnWebsite pairing={{ bridgeAddress: 'http://127.0.0.1:47821', code: 'K7QM-4ZPX', pairedBrowserCount: 1 }} {...pairingActions} />);
    expect(screen.getByLabelText('Pairing code K 7 Q M 4 Z P X').textContent).toBe('K7QM-4ZPX');
    expect(screen.getByRole('link', { name: 'the Play page' }).getAttribute('href')).toBe('https://dancedance.studio/play');
    expect(screen.getByText('1 browser is paired.')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Forget paired browsers' }));
    expect(pairingActions.onForgetPairedBrowsers).toHaveBeenCalled();
  });

  it('says what to do when Sync couldn’t open its address', () => {
    render(<PlayOnWebsite pairing={{ bridgeAddress: null, code: null, pairedBrowserCount: 0 }} {...pairingActions} />);
    expect(screen.getByText(/other programs use ports 47821 to 47823/)).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Pair a browser' })).toBeNull();
  });

  it('sits on the Generators screen in the desktop app', () => {
    renderGenerators({ playOnWebsite: { pairing: { bridgeAddress: 'http://127.0.0.1:47821', code: null, pairedBrowserCount: 2 }, ...pairingActions } });
    expect(screen.getByRole('region', { name: 'Play on the website' }).textContent).toContain('2 browsers are paired.');
  });
});

describe('GeneratorsScreen without generators of the player’s own', () => {
  it('points to the prompt above, and to Add a generator in bold for an address from someone', () => {
    renderGenerators({ generators: [] });
    const emptyNote = screen.getByText(/No generators of your own yet/);
    expect(emptyNote.textContent).toBe('No generators of your own yet. Connect one with the prompt above, or use Add a generator if someone gave you an address.');
    expect(within(emptyNote).getByText('Add a generator').tagName).toBe('B');
  });
});

describe('WebsiteGeneratorsScreen', () => {
  it('shows the site’s generator, and says the player’s own generators run in the desktop app', () => {
    render(<WebsiteGeneratorsScreen dancedanceGenerator={FAKE_DANCEDANCE_GENERATOR} makeSongHref="/make" desktopAppHref="/sync/about#get-the-app" playPageHref="/play" />);
    expect(screen.getByRole('link', { name: 'Make a song' }).getAttribute('href')).toBe('/make');
    expect(within(screen.getByRole('region', { name: 'superstep generator' })).getByText('1 TOKEN')).toBeDefined();
    const yourGenerators = screen.getByRole('region', { name: 'Your generators' });
    expect(yourGenerators.textContent).toContain('Your generators run on your computer, in the superstep Sync app.');
    expect(within(yourGenerators).getByRole('link', { name: 'Get the app' }).getAttribute('href')).toBe('/sync/about#get-the-app');
    expect(within(yourGenerators).getByRole('button', { name: 'Copy for your agent' })).toBeDefined();
  });

  it('hides what only the app can do, and offers a yellow Get the app button to the download page instead', () => {
    render(<WebsiteGeneratorsScreen dancedanceGenerator={FAKE_DANCEDANCE_GENERATOR} makeSongHref="/make" desktopAppHref="/sync/download" playPageHref="/play" />);
    expect(screen.queryByRole('button', { name: 'Add a generator' })).toBeNull();
    expect(screen.queryByRole('article')).toBeNull();
    expect(screen.queryByText('Songs being made')).toBeNull();
    expect(screen.queryByText('My generated songs')).toBeNull();
    expect(screen.queryByText(/No generators of your own yet/)).toBeNull();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Open Audio Links' })).toBeNull();
    const getTheApp = screen.getByRole('link', { name: 'Get the app' });
    expect(getTheApp.getAttribute('href')).toBe('/sync/download');
    expect(getTheApp.className).toBe('sv-sync-button');
    expect(getTheApp.closest('.sv-sync-generators-app-note')?.textContent).toContain('Your generators run on your computer, in the superstep Sync app. Get the app to add one. Songs they make play on the Play page.');
  });
});
