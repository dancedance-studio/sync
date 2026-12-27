/** How well two onset envelopes must correlate to be the same music: the engine's own rule. */
export const SAME_EDIT_MINIMUM_CORRELATION = 0.6;
const MAXIMUM_LENGTH_DIFFERENCE_SECONDS = 3;
/** Copies of one edit differ by leading silence or a cut-off start, not by more than a few seconds. */
const MAXIMUM_SHIFT_SECONDS = 15;
const MINIMUM_OVERLAP_SECONDS = 5;
const STANDARD_DEVIATION_GUARD = 1e-9;
/** Wide enough to take away what one number per frame cannot show, narrow enough to keep neighbouring notes apart. */
const SMOOTHING_WIDTH_FRAMES = 1.5;
const SMOOTHING_REACH_FRAMES = 5;
/** A smoothed peak may sit this far from the sharp peak it came from; the shortest notes are further apart. */
const SHARP_PEAK_REACH_FRAMES = 4;

export interface RealignResult {
  /** How much later the music starts in the player's file than in superstep's audio (negative: earlier). */
  shiftSeconds: number;
  /** Pearson correlation of the overlapping parts of the two envelopes at the best whole-frame shift. */
  correlation: number;
  isSameEdit: boolean;
}

interface CorrelationCurve {
  storedLength: number;
  playerLength: number;
  getValueAtLag: (lag: number) => number;
}

interface LagRange {
  lowestLag: number;
  highestLag: number;
}

/**
 * Lines the player's file up with the song's fingerprint: standardise both envelopes, find the best lag within ±15 s,
 * call it the same edit when the overlapping parts correlate well and the lengths nearly agree, then refine the lag
 * below one frame with a parabola.
 *
 * The verdict is exactly the engine's realign_offset. The shift is the engine's too, unless the music repeats and fits
 * better at another place between two frames: the engine looks at whole frames only, so it can be one beat or one bar
 * off there.
 */
export function realignOffset({ storedEnvelope, playerEnvelope, envelopeRateHertz }: { storedEnvelope: ArrayLike<number>; playerEnvelope: ArrayLike<number>; envelopeRateHertz: number }): RealignResult {
  if (storedEnvelope.length === 0 || playerEnvelope.length === 0) throw new Error('An onset envelope is empty, so the music cannot be lined up. Check that the song and the file both have sound.');
  const stored = standardize(storedEnvelope);
  const player = standardize(playerEnvelope);
  const curve = buildCorrelationCurve({ stored, player });
  const searchedLags = getSearchedLags({ curve, maximumLag: Math.floor(MAXIMUM_SHIFT_SECONDS * envelopeRateHertz) });
  const wholeFrameLag = getHighestLag({ curve, ...searchedLags });
  const correlation = getOverlapCorrelation({ stored, player, lag: wholeFrameLag, envelopeRateHertz });
  const lengthDifferenceSeconds = Math.abs(stored.length - player.length) / envelopeRateHertz;
  const isSameEdit = correlation >= SAME_EDIT_MINIMUM_CORRELATION && lengthDifferenceSeconds <= MAXIMUM_LENGTH_DIFFERENCE_SECONDS;
  // The verdict comes first, at the highest whole frame: a right place between two frames correlates lower on whole
  // frames, and must not turn a file that matches into another edit.
  const bestLag = isSameEdit ? getBestLag({ curve, searchedLags }) : wholeFrameLag;
  return { shiftSeconds: (bestLag + getPeakRefinement({ curve, lag: bestLag })) / envelopeRateHertz, correlation, isSameEdit };
}

function standardize(envelope: ArrayLike<number>): Float64Array {
  const values = Float64Array.from(envelope);
  const mean = getMean(values);
  const deviation = Math.sqrt(getMean(values.map((value) => (value - mean) ** 2)));
  return values.map((value) => (value - mean) / (deviation + STANDARD_DEVIATION_GUARD));
}

/** The full cross-correlation at one lag: Σ player[n + lag] · stored[n]. Positive lags mean the player's music starts later. */
function buildCorrelationCurve({ stored, player }: { stored: Float64Array; player: Float64Array }): CorrelationCurve {
  const getValueAtLag = (lag: number): number => {
    const firstStored = Math.max(0, -lag);
    const endStored = Math.min(stored.length, player.length - lag);
    let total = 0;
    for (let index = firstStored; index < endStored; index += 1) total += (player[index + lag] ?? 0) * (stored[index] ?? 0);
    return total;
  };
  return { storedLength: stored.length, playerLength: player.length, getValueAtLag: keepValues(getValueAtLag) };
}

/** Each lag goes over the whole song, and the peaks ask for the same lags many times. */
function keepValues(getValueAtLag: (lag: number) => number): (lag: number) => number {
  const valuesByLag = new Map<number, number>();
  return (lag) => {
    const value = valuesByLag.get(lag) ?? getValueAtLag(lag);
    valuesByLag.set(lag, value);
    return value;
  };
}

function getSearchedLags({ curve, maximumLag }: { curve: CorrelationCurve; maximumLag: number }): LagRange {
  return { lowestLag: Math.max(-(curve.storedLength - 1), -maximumLag), highestLag: Math.min(curve.playerLength - 1, maximumLag) };
}

/**
 * The whole frame nearest to where the music fits best, also when that place falls between two frames. In music that
 * repeats, the right place can fall between frames while the place one bar away falls on one and looks higher. The
 * smoothed curve shows both at their true height, so it picks the place; the sharp curve then gives the frame.
 */
function getBestLag({ curve, searchedLags }: { curve: CorrelationCurve; searchedLags: LagRange }): number {
  const smoothedPeakLag = getHighestLag({ curve: buildPeakHeightCurve(buildSmoothedCurve(curve)), ...searchedLags });
  return getHighestLag({
    curve,
    lowestLag: Math.max(searchedLags.lowestLag, smoothedPeakLag - SHARP_PEAK_REACH_FRAMES),
    highestLag: Math.min(searchedLags.highestLag, smoothedPeakLag + SHARP_PEAK_REACH_FRAMES),
  });
}

/** The first highest lag, as numpy's argmax picks it. */
function getHighestLag({ curve, lowestLag, highestLag }: { curve: CorrelationCurve } & LagRange): number {
  let bestLag = lowestLag;
  let bestValue = -Infinity;
  for (let lag = lowestLag; lag <= highestLag; lag += 1) {
    const value = curve.getValueAtLag(lag);
    if (value <= bestValue) continue;
    bestValue = value;
    bestLag = lag;
  }
  return bestLag;
}

/**
 * Drum hits change faster than 100 frames a second can hold, so a sharp peak between two frames cannot be rebuilt from
 * its neighbours, not even with a sinc. A Gaussian keeps only the slower part, which can.
 */
function buildSmoothedCurve(curve: CorrelationCurve): CorrelationCurve {
  const offsets = Array.from({ length: 2 * SMOOTHING_REACH_FRAMES + 1 }, (_, index) => index - SMOOTHING_REACH_FRAMES);
  const weights = offsets.map((offset) => Math.exp(-(offset ** 2) / (2 * SMOOTHING_WIDTH_FRAMES ** 2)));
  const getValueAtLag = (lag: number): number => offsets.reduce((total, offset, index) => total + (weights[index] ?? 0) * curve.getValueAtLag(lag + offset), 0);
  return { ...curve, getValueAtLag: keepValues(getValueAtLag) };
}

/** At a peak, the height of the parabola through it and its neighbours; everywhere else, the curve itself. */
function buildPeakHeightCurve(curve: CorrelationCurve): CorrelationCurve {
  const getValueAtLag = (lag: number): number => {
    const [left, middle, right] = [curve.getValueAtLag(lag - 1), curve.getValueAtLag(lag), curve.getValueAtLag(lag + 1)];
    const curvature = left - 2 * middle + right;
    const isPeak = middle >= left && middle >= right && curvature < 0;
    return isPeak ? middle - (left - right) ** 2 / (8 * curvature) : middle;
  };
  return { ...curve, getValueAtLag };
}

/** Sub-frame peak position from a parabola through the peak and its neighbours (−0.5 … 0.5 frames). */
function getPeakRefinement({ curve, lag }: { curve: CorrelationCurve; lag: number }): number {
  const isCurveEdge = lag === -(curve.storedLength - 1) || lag === curve.playerLength - 1;
  if (isCurveEdge) return 0;
  const [left, middle, right] = [curve.getValueAtLag(lag - 1), curve.getValueAtLag(lag), curve.getValueAtLag(lag + 1)];
  const curvature = left - 2 * middle + right;
  if (curvature === 0) return 0;
  return Math.min(0.5, Math.max(-0.5, (0.5 * (left - right)) / curvature));
}

/** Pearson correlation of the parts that overlap when the player's envelope is shifted back by `lag` frames. */
function getOverlapCorrelation({ stored, player, lag, envelopeRateHertz }: { stored: Float64Array; player: Float64Array; lag: number; envelopeRateHertz: number }): number {
  const storedPart = stored.subarray(Math.max(0, -lag));
  const playerPart = player.subarray(Math.max(0, lag));
  const length = Math.min(storedPart.length, playerPart.length);
  if (length < MINIMUM_OVERLAP_SECONDS * envelopeRateHertz) return 0;
  return getPearsonCorrelation({ first: storedPart.subarray(0, length), second: playerPart.subarray(0, length) });
}

/** A flat part has no correlation; numpy would answer NaN, which is never the same edit either. */
function getPearsonCorrelation({ first, second }: { first: Float64Array; second: Float64Array }): number {
  const firstMean = getMean(first);
  const secondMean = getMean(second);
  let covariance = 0;
  let firstVariance = 0;
  let secondVariance = 0;
  for (let index = 0; index < first.length; index += 1) {
    const firstDeviation = (first[index] ?? 0) - firstMean;
    const secondDeviation = (second[index] ?? 0) - secondMean;
    covariance += firstDeviation * secondDeviation;
    firstVariance += firstDeviation * firstDeviation;
    secondVariance += secondDeviation * secondDeviation;
  }
  if (firstVariance === 0 || secondVariance === 0) return 0;
  return Math.min(1, Math.max(-1, covariance / Math.sqrt(firstVariance * secondVariance)));
}

function getMean(values: Float64Array): number {
  let total = 0;
  for (const value of values) total += value;
  return total / values.length;
}
