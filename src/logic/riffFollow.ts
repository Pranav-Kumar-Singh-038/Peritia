import type {
  RiffChart,
  RiffFollowWrongAttempt,
  RiffNote,
  RiffNoteResult,
  RiffTake,
} from '../types';
import { isPitchAccepted } from './riff';

/** How many upcoming tab notes (including the current note) can match one pitch. */
export const FOLLOW_LOOKAHEAD_NOTES = 6;
/**
 * Intervals slower than one beat at ~28.6 BPM are treated as pauses rather
 * than tempo data. 30 BPM is the slowest useful practice tempo.
 */
export const FOLLOW_MAX_BEAT_MS = 2100;
export const FOLLOW_MIN_BPM = 20;
export const FOLLOW_MAX_BPM = 300;
/** A transition is a hesitation when it is this much slower than recent pace. */
export const FOLLOW_HESITATION_RATIO = 1.6;
export const FOLLOW_HESITATION_EXTRA_MS = 120;

export interface RiffFollowRun {
  chartId: string;
  startedAtMs: number;
  cursor: number;
  results: Record<number, RiffNoteResult>;
  wrongAttempts: RiffFollowWrongAttempt[];
  /** Current consecutive clean, first-try matches. */
  streak: number;
  bestStreak: number;
  lastMatchedIndex: number | null;
  lastMatchedBeat: number;
  lastMatchedOnsetMs: number;
  /** Last few measured local BPM values, used as the hesitation reference. */
  recentBpms: number[];
  completed: boolean;
  endedAtMs?: number;
}

export type RiffFollowFeedback =
  | {
      kind: 'hit';
      index: number;
      expectedMidi: number;
      heardMidi: number;
      skipped: number;
      onsetMs: number;
      localBpm?: number;
    }
  | {
      kind: 'wrong';
      index: number;
      expectedMidi: number;
      heardMidi: number;
      onsetMs: number;
    };

export interface RiffFollowBarSummary {
  bar: number;
  startBeat: number;
  endBeat: number;
  notesTotal: number;
  hits: number;
  skipped: number;
  missed: number;
  wrongAttempts: number;
  accuracy: number;
  averageBpm: number | null;
  speedPercent: number | null;
  hesitationCount: number;
  hesitationMs: number;
}

export interface RiffFollowSummary {
  pitchAccuracy: number;
  notesHit: number;
  notesTotal: number;
  skipped: number;
  missed: number;
  wrongAttempts: number;
  wrongNotes: number;
  streak: number;
  averageBpm: number | null;
  speedPercent: number | null;
  durationMs: number;
  hesitationCount: number;
  totalHesitationMs: number;
  bars: RiffFollowBarSummary[];
}

export interface RiffFollowNoteInput {
  midi: number;
  startMs: number;
  confidence?: number;
}

export interface RiffFollowNoteEndInput {
  midi: number;
  startMs: number;
  durationMs: number;
}

export interface RiffFollowNoteOptions {
  calibrationMs?: number;
  lookahead?: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

function baseResult(
  index: number,
  note: RiffNote,
  grade: RiffNoteResult['grade'],
): RiffNoteResult {
  return {
    index,
    expectedMidi: note.midi,
    pitchCorrect: grade === 'hit',
    timingScore: 0,
    grade,
  };
}

export function createFollowRun(startedAtMs = 0, chartId = ''): RiffFollowRun {
  return {
    chartId,
    startedAtMs,
    cursor: 0,
    results: {},
    wrongAttempts: [],
    streak: 0,
    bestStreak: 0,
    lastMatchedIndex: null,
    lastMatchedBeat: 0,
    lastMatchedOnsetMs: 0,
    recentBpms: [],
    completed: false,
  };
}

/**
 * Aligns one detected monophonic note to the pending tab. The current note or
 * one of the next few notes may match; matching ahead marks the skipped notes.
 * A wrong pitch is recorded without moving the cursor, and pauses do nothing.
 */
export function processFollowNote(
  run: RiffFollowRun,
  chart: RiffChart,
  event: RiffFollowNoteInput,
  options: RiffFollowNoteOptions = {},
): { run: RiffFollowRun; feedback: RiffFollowFeedback | null } {
  const total = chart.notes.length;
  if (run.completed || run.cursor >= total) return { run, feedback: null };

  const calibrationMs = options.calibrationMs ?? 0;
  const lookahead = Math.max(1, Math.floor(options.lookahead ?? FOLLOW_LOOKAHEAD_NOTES));
  const onsetMs = Math.max(0, event.startMs - calibrationMs - run.startedAtMs);
  const heardMidi = Math.round(event.midi);

  let matchIndex = -1;
  const lastCandidate = Math.min(total, run.cursor + lookahead);
  for (let index = run.cursor; index < lastCandidate; index += 1) {
    if (isPitchAccepted(chart.notes[index], heardMidi)) {
      matchIndex = index;
      break;
    }
  }

  if (matchIndex < 0) {
    const expectedNote = chart.notes[run.cursor];
    const attempt: RiffFollowWrongAttempt = {
      expectedIndex: run.cursor,
      expectedMidi: expectedNote.midi,
      heardMidi,
      atMs: Math.round(onsetMs),
    };
    return {
      run: {
        ...run,
        wrongAttempts: [...run.wrongAttempts, attempt],
        streak: 0,
      },
      feedback: {
        kind: 'wrong',
        index: run.cursor,
        expectedMidi: expectedNote.midi,
        heardMidi,
        onsetMs: Math.round(onsetMs),
      },
    };
  }

  const skippedCount = matchIndex - run.cursor;
  const results = { ...run.results };
  for (let index = run.cursor; index < matchIndex; index += 1) {
    results[index] = baseResult(index, chart.notes[index], 'skipped');
  }

  const note = chart.notes[matchIndex];
  let intervalMs: number | undefined;
  let intervalBeats: number | undefined;
  let localBpm: number | undefined;
  let hesitationMs: number | undefined;

  if (run.lastMatchedIndex !== null && matchIndex > run.lastMatchedIndex) {
    const beatDelta = note.startBeat - run.lastMatchedBeat;
    const elapsed = onsetMs - run.lastMatchedOnsetMs;
    if (
      beatDelta > 0 &&
      elapsed > 0 &&
      elapsed <= beatDelta * FOLLOW_MAX_BEAT_MS
    ) {
      intervalMs = Math.round(elapsed);
      intervalBeats = beatDelta;
      const rawBpm = (60000 * beatDelta) / elapsed;
      localBpm = clamp(rawBpm, FOLLOW_MIN_BPM, FOLLOW_MAX_BPM);
      if (run.recentBpms.length > 0) {
        const referenceBpm = median(run.recentBpms);
        const expectedMs = (60000 * beatDelta) / referenceBpm;
        const limitMs =
          expectedMs * FOLLOW_HESITATION_RATIO + FOLLOW_HESITATION_EXTRA_MS;
        if (elapsed > limitMs) {
          hesitationMs = Math.round(elapsed - expectedMs);
        }
      }
    }
  }

  const hadWrongForNote = run.wrongAttempts.some(
    (attempt) => attempt.expectedIndex === matchIndex,
  );
  const streak =
    skippedCount > 0 ? 1 : hadWrongForNote ? 0 : run.streak + 1;
  const bestStreak = Math.max(run.bestStreak, streak);
  const hit: RiffNoteResult = {
    ...baseResult(matchIndex, note, 'hit'),
    detectedMidi: heardMidi,
    playedAtMs: Math.round(onsetMs),
    ...(intervalMs !== undefined ? { intervalMs, intervalBeats } : {}),
    ...(localBpm !== undefined ? { localBpm: Math.round(localBpm * 10) / 10 } : {}),
    ...(hesitationMs !== undefined ? { hesitationMs } : {}),
  };
  results[matchIndex] = hit;

  const recentBpms =
    localBpm !== undefined
      ? [...run.recentBpms, localBpm].slice(-4)
      : run.recentBpms;

  return {
    run: {
      ...run,
      cursor: matchIndex + 1,
      results,
      streak,
      bestStreak,
      lastMatchedIndex: matchIndex,
      lastMatchedBeat: note.startBeat,
      lastMatchedOnsetMs: onsetMs,
      recentBpms,
    },
    feedback: {
      kind: 'hit',
      index: matchIndex,
      expectedMidi: note.midi,
      heardMidi,
      skipped: skippedCount,
      onsetMs: Math.round(onsetMs),
      ...(localBpm !== undefined ? { localBpm } : {}),
    },
  };
}

/** Manual skip: marks the current note skipped and starts the next timing gap fresh. */
export function skipFollowNote(
  run: RiffFollowRun,
  chart: RiffChart,
): RiffFollowRun {
  const total = chart.notes.length;
  if (run.completed || run.cursor >= total) return run;
  return {
    ...run,
    cursor: run.cursor + 1,
    results: {
      ...run.results,
      [run.cursor]: baseResult(run.cursor, chart.notes[run.cursor], 'skipped'),
    },
    streak: 0,
    lastMatchedIndex: null,
    lastMatchedBeat: 0,
    lastMatchedOnsetMs: 0,
  };
}

/**
 * Clears the current bar's outcomes and returns the cursor to its first note.
 * Earlier bars stay scored; the next transition after the restart re-seeds pace.
 */
export function restartFollowBar(
  run: RiffFollowRun,
  chart: RiffChart,
): RiffFollowRun {
  const total = chart.notes.length;
  if (run.completed || run.cursor >= total) return run;
  const beatsPerBar = Math.max(1, chart.timeSignature?.[0] ?? 4);
  const bar = Math.floor(chart.notes[run.cursor].startBeat / beatsPerBar);
  const barIndices: number[] = [];
  for (let index = 0; index < total; index += 1) {
    if (Math.floor(chart.notes[index].startBeat / beatsPerBar) === bar) {
      barIndices.push(index);
    }
  }
  if (barIndices.length === 0) return run;
  const firstIndex = barIndices[0];
  const barSet = new Set(barIndices);
  const results = { ...run.results };
  for (const index of barIndices) delete results[index];
  const wrongAttempts = run.wrongAttempts.filter(
    (attempt) => !barSet.has(attempt.expectedIndex),
  );

  // Do not time the pause spent pressing Restart as a transition: the first
  // matched note after the restart seeds the new anchor without an interval.
  return {
    ...run,
    cursor: firstIndex,
    results,
    wrongAttempts,
    streak: 0,
    lastMatchedIndex: null,
    lastMatchedBeat: 0,
    lastMatchedOnsetMs: 0,
    recentBpms: [],
  };
}

/** Ends the take; every note not yet played becomes missed. */
export function finishFollowRun(
  run: RiffFollowRun,
  chart: RiffChart,
  endedAtMs = Date.now(),
): RiffFollowRun {
  if (run.completed) return run;
  const results = { ...run.results };
  for (let index = 0; index < chart.notes.length; index += 1) {
    if (!results[index]) {
      results[index] = baseResult(index, chart.notes[index], 'missed');
    }
  }
  return {
    ...run,
    cursor: chart.notes.length,
    results,
    streak: 0,
    completed: true,
    endedAtMs,
  };
}

/** Attaches the native note length from onNoteEnd without changing scoring. */
export function recordFollowNoteEnd(
  run: RiffFollowRun,
  event: RiffFollowNoteEndInput,
  options: { calibrationMs?: number } = {},
): RiffFollowRun {
  const calibrationMs = options.calibrationMs ?? 0;
  const onsetMs = Math.round(event.startMs - calibrationMs - run.startedAtMs);
  const heardMidi = Math.round(event.midi);
  const durationMs = Math.max(0, Math.round(event.durationMs));

  for (const [key, result] of Object.entries(run.results)) {
    if (
      result.grade === 'hit' &&
      result.detectedMidi === heardMidi &&
      typeof result.playedAtMs === 'number' &&
      Math.abs(result.playedAtMs - onsetMs) <= 2
    ) {
      const index = Number(key);
      return {
        ...run,
        results: {
          ...run.results,
          [index]: { ...result, durationMs },
        },
      };
    }
  }

  for (let index = run.wrongAttempts.length - 1; index >= 0; index -= 1) {
    const attempt = run.wrongAttempts[index];
    if (
      attempt.heardMidi === heardMidi &&
      Math.abs(attempt.atMs - onsetMs) <= 2
    ) {
      const wrongAttempts = [...run.wrongAttempts];
      wrongAttempts[index] = { ...attempt, durationMs };
      return { ...run, wrongAttempts };
    }
  }

  return run;
}

export function summarizeFollowRun(
  run: RiffFollowRun,
  chart: RiffChart,
): RiffFollowSummary {
  const total = chart.notes.length;
  const beatsPerBar = Math.max(1, chart.timeSignature?.[0] ?? 4);
  const lastNoteBar =
    total > 0
      ? Math.floor(chart.notes[total - 1].startBeat / beatsPerBar)
      : 0;
  const barCount = Math.max(
    1,
    Math.ceil(Math.max(chart.totalBeats, (lastNoteBar + 1) * beatsPerBar) / beatsPerBar),
  );

  const resultFor = (index: number): RiffNoteResult =>
    run.results[index] ?? baseResult(index, chart.notes[index], 'missed');

  let hits = 0;
  let skipped = 0;
  let missed = 0;
  let hesitationCount = 0;
  let totalHesitationMs = 0;
  let totalIntervalBeats = 0;
  let totalIntervalMs = 0;

  const barBuckets = Array.from({ length: barCount }, (_, index) => ({
    bar: index + 1,
    startBeat: index * beatsPerBar,
    endBeat: (index + 1) * beatsPerBar,
    notesTotal: 0,
    hits: 0,
    skipped: 0,
    missed: 0,
    wrongAttempts: 0,
    intervalBeats: 0,
    intervalMs: 0,
    hesitationCount: 0,
    hesitationMs: 0,
  }));

  for (let index = 0; index < total; index += 1) {
    const note = chart.notes[index];
    const result = resultFor(index);
    const barIndex = clamp(Math.floor(note.startBeat / beatsPerBar), 0, barCount - 1);
    const bucket = barBuckets[barIndex];
    bucket.notesTotal += 1;
    if (result.grade === 'hit') {
      hits += 1;
      bucket.hits += 1;
    } else if (result.grade === 'skipped') {
      skipped += 1;
      bucket.skipped += 1;
    } else {
      missed += 1;
      bucket.missed += 1;
    }
    if (
      result.grade === 'hit' &&
      typeof result.intervalMs === 'number' &&
      result.intervalMs > 0 &&
      typeof result.intervalBeats === 'number' &&
      result.intervalBeats > 0
    ) {
      totalIntervalBeats += result.intervalBeats;
      totalIntervalMs += result.intervalMs;
      bucket.intervalBeats += result.intervalBeats;
      bucket.intervalMs += result.intervalMs;
    }
    if (typeof result.hesitationMs === 'number' && result.hesitationMs > 0) {
      hesitationCount += 1;
      totalHesitationMs += result.hesitationMs;
      bucket.hesitationCount += 1;
      bucket.hesitationMs += result.hesitationMs;
    }
  }

  const wrongByBar = new Map<number, number>();
  for (const attempt of run.wrongAttempts) {
    const note = chart.notes[attempt.expectedIndex];
    if (!note) continue;
    const barIndex = clamp(Math.floor(note.startBeat / beatsPerBar), 0, barCount - 1);
    wrongByBar.set(barIndex, (wrongByBar.get(barIndex) ?? 0) + 1);
  }

  const averageBpm =
    totalIntervalBeats > 0 && totalIntervalMs > 0
      ? clamp(
          (60000 * totalIntervalBeats) / totalIntervalMs,
          FOLLOW_MIN_BPM,
          FOLLOW_MAX_BPM,
        )
      : null;
  const speedPercent =
    averageBpm !== null && chart.tempo > 0
      ? (averageBpm / chart.tempo) * 100
      : null;
  const accuracy = total > 0 ? (hits / total) * 100 : 0;

  const bars: RiffFollowBarSummary[] = barBuckets.map((bucket, barIndex) => {
    const barBpm =
      bucket.intervalBeats > 0 && bucket.intervalMs > 0
        ? clamp(
            (60000 * bucket.intervalBeats) / bucket.intervalMs,
            FOLLOW_MIN_BPM,
            FOLLOW_MAX_BPM,
          )
        : null;
    return {
      bar: bucket.bar,
      startBeat: bucket.startBeat,
      endBeat: bucket.endBeat,
      notesTotal: bucket.notesTotal,
      hits: bucket.hits,
      skipped: bucket.skipped,
      missed: bucket.missed,
      wrongAttempts: wrongByBar.get(barIndex) ?? 0,
      accuracy:
        bucket.notesTotal > 0 ? (bucket.hits / bucket.notesTotal) * 100 : 0,
      averageBpm: barBpm,
      speedPercent:
        barBpm !== null && chart.tempo > 0 ? (barBpm / chart.tempo) * 100 : null,
      hesitationCount: bucket.hesitationCount,
      hesitationMs: bucket.hesitationMs,
    };
  });

  return {
    pitchAccuracy: accuracy,
    notesHit: hits,
    notesTotal: total,
    skipped,
    missed,
    wrongAttempts: run.wrongAttempts.length,
    wrongNotes: new Set(run.wrongAttempts.map((attempt) => attempt.expectedIndex)).size,
    streak: run.bestStreak,
    averageBpm,
    speedPercent,
    durationMs:
      run.endedAtMs !== undefined
        ? Math.max(0, run.endedAtMs - run.startedAtMs)
        : 0,
    hesitationCount,
    totalHesitationMs: Math.round(totalHesitationMs),
    bars,
  };
}

/** Formats one line for legacy library/journal lists. */
export function followTakeSummary(take: RiffTake): string {
  const speed =
    typeof take.averageBpm === 'number'
      ? ` · ${Math.round(take.averageBpm)} BPM`
      : '';
  return `Follow · ${Math.round(take.pitchAccuracy)}% accuracy${speed}`;
}
