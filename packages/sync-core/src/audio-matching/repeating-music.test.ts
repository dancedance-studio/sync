import { describe, expect, it } from 'vitest';
import type { DecodedAudio } from './audio-decoder';
import { buildFingerprint, getAudioMatch } from './audio-match';
import { ENVELOPE_RATE_HERTZ } from './onset-envelope';
import { realignOffset } from './realign-offset';
import { applyClipOperations, buildSeededRandom, renderSyntheticSong, SYNTHETIC_SAMPLE_RATE, type SyntheticEvent } from './testing/synthetic-audio';

const SONG_SECONDS = 30;
const QUIET_SECONDS = 1;
/** At 128 bpm a bar is 187.5 frames: half a frame later in the file, one bar away falls exactly on a frame. */
const BEAT_SECONDS = 60 / 128;
const BAR_SECONDS = 4 * BEAT_SECONDS;
const HALF_FRAME_SECONDS = 0.005;
const SHIFT_DECIMALS = 2;

const songSamples = renderRepeatingSong();
const storedFingerprint = buildFingerprint(buildAudio(songSamples));

/** The same bar again and again, as a drum machine plays it, with a second of quiet at both ends. */
function renderRepeatingSong(): Float32Array {
  const events: SyntheticEvent[] = [];
  const beatCount = Math.floor((SONG_SECONDS - 2 * QUIET_SECONDS) / BEAT_SECONDS);
  for (let beat = 0; beat < beatCount; beat += 1) {
    events.push({ kind: 'kick', startSample: getBeatSample(beat), sampleCount: 14000, amplitude: 0.6 });
    events.push({ kind: 'noise', startSample: getBeatSample(beat + 0.5), sampleCount: 3000, amplitude: 0.15, seed: 11, decaySamples: 500 });
    if (beat % 2 === 1) events.push({ kind: 'noise', startSample: getBeatSample(beat), sampleCount: 7000, amplitude: 0.35, seed: 12, decaySamples: 1800 });
    if (beat % 4 === 2) events.push({ kind: 'noise', startSample: getBeatSample(beat + 0.75), sampleCount: 3000, amplitude: 0.2, seed: 13, decaySamples: 700 });
  }
  return renderSyntheticSong({ sampleCount: getSampleCount(SONG_SECONDS), events });
}

function getBeatSample(beat: number): number {
  return getSampleCount(QUIET_SECONDS + beat * BEAT_SECONDS);
}

function getSampleCount(seconds: number): number {
  return Math.round(seconds * SYNTHETIC_SAMPLE_RATE);
}

function buildAudio(samples: Float32Array): DecodedAudio {
  return { samples, sampleRate: SYNTHETIC_SAMPLE_RATE };
}

/** The song with its music later (quiet in front) or, for a negative number, with its start cut off. */
function moveMusic(seconds: number): Float32Array {
  const movedSamples = Math.abs(getSampleCount(seconds));
  if (seconds >= 0) return applyClipOperations({ samples: songSamples, operations: [{ kind: 'pad-start', sampleCount: movedSamples }] });
  return applyClipOperations({ samples: songSamples, operations: [{ kind: 'take', fromSample: movedSamples, sampleCount: songSamples.length - movedSamples }] });
}

/**
 * An envelope of very short hits, the same in every bar. Such hits lose the most between two frames, so the right
 * place correlates below 0.6 there while the place one bar away does not.
 */
function buildShortHitsEnvelope({ movedFrames, noise }: { movedFrames: number; noise: number }): Float64Array {
  const getNextRandom = buildSeededRandom(5);
  const barFrames = BAR_SECONDS * ENVELOPE_RATE_HERTZ;
  const hitFramesInBar = [0, 31, 47, 94, 118, 141, 160];
  return Float64Array.from({ length: SONG_SECONDS * ENVELOPE_RATE_HERTZ }, (_, frame) => {
    const frameInBar = (frame - movedFrames + barFrames) % barFrames;
    const hits = hitFramesInBar.reduce((total, hitFrame) => total + Math.exp(-2 * getDistanceInBar({ first: frameInBar, second: hitFrame, barFrames }) ** 2), 0);
    return hits + noise * getNextRandom();
  });
}

function getDistanceInBar({ first, second, barFrames }: { first: number; second: number; barFrames: number }): number {
  const distance = Math.abs(first - second);
  return Math.min(distance, barFrames - distance);
}

describe('music that repeats exactly', () => {
  it.for([
    { name: 'half a frame later', seconds: HALF_FRAME_SECONDS },
    { name: 'half a frame earlier', seconds: -HALF_FRAME_SECONDS },
    { name: 'one beat later', seconds: BEAT_SECONDS },
    { name: 'one beat earlier', seconds: -BEAT_SECONDS },
    { name: 'one bar later', seconds: BAR_SECONDS },
    { name: 'one bar and half a frame later', seconds: BAR_SECONDS + HALF_FRAME_SECONDS },
    { name: 'one bar earlier', seconds: -BAR_SECONDS },
    { name: 'one bar less half a frame earlier', seconds: -BAR_SECONDS + HALF_FRAME_SECONDS },
  ])('is lined up at the right bar when it starts $name', ({ seconds }) => {
    const match = getAudioMatch({ sourceId: 'loop.ogg', audio: buildAudio(moveMusic(seconds)), storedFingerprint });
    expect(match).toEqual({ kind: 'matched', sourceId: 'loop.ogg', shiftSeconds: expect.closeTo(seconds, SHIFT_DECIMALS) as number });
  });

  it('stays the same edit when its right place, between two frames, looks too unlike', () => {
    const storedEnvelope = buildShortHitsEnvelope({ movedFrames: 0, noise: 0 });
    const playerEnvelope = buildShortHitsEnvelope({ movedFrames: 0.5, noise: 0.6 });
    const result = realignOffset({ storedEnvelope, playerEnvelope, envelopeRateHertz: ENVELOPE_RATE_HERTZ });
    expect(result.shiftSeconds).toBeCloseTo(HALF_FRAME_SECONDS, SHIFT_DECIMALS);
    expect(result.isSameEdit).toBe(true);
  });
});
