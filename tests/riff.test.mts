import assert from 'node:assert/strict';
import test from 'node:test';
import type { RiffChart, RiffNoteResult } from '../src/types.ts';
import {
  RIFF_MAX_TEMPO,
  RIFF_MIN_TEMPO,
  clampRiffTempo,
  riffNoteGrade,
  riffTempoForChart,
  summarizeRiffResults,
  timingGrade,
} from '../src/logic/riff.ts';

function chartWith(count: number): RiffChart {
  return {
    id: 'test-riff',
    title: 'Test riff',
    artist: 'Test',
    source: 'Test',
    tuning: 'Standard E A D G B e',
    tempo: 100,
    timeSignature: [4, 4],
    difficulty: 'easy',
    notes: Array.from({ length: count }, (_, index) => ({
      startBeat: index,
      durationBeats: 1,
      midi: 60 + index,
      string: 1,
      fret: index,
    })),
    totalBeats: count,
  };
}

function result(
  index: number,
  overrides: Partial<RiffNoteResult> = {},
): RiffNoteResult {
  return {
    index,
    expectedMidi: 60 + index,
    pitchCorrect: true,
    timingMs: 0,
    timingScore: 1,
    grade: 'perfect',
    ...overrides,
  };
}

test('practice tempo stays within the supported range and defaults to the chart tempo', () => {
  assert.equal(RIFF_MIN_TEMPO, 30);
  assert.equal(RIFF_MAX_TEMPO, 200);
  assert.equal(clampRiffTempo(5), 30);
  assert.equal(clampRiffTempo(500), 200);
  assert.equal(clampRiffTempo(33.4), 33);
  assert.equal(clampRiffTempo(Number.NaN), 30);
  assert.equal(riffTempoForChart(undefined, 'riff', 100), 100);
  assert.equal(riffTempoForChart({ riff: 30 }, 'riff', 100), 30);
  assert.equal(riffTempoForChart({ riff: 200 }, 'riff', 100), 200);
});

test('note grades distinguish late notes from wrong and missed notes', () => {
  assert.equal(riffNoteGrade(40, true), 'perfect');
  assert.equal(riffNoteGrade(-120, true), 'good');
  assert.equal(riffNoteGrade(180, true), 'late');
  assert.equal(riffNoteGrade(0, false), 'wrong');
  assert.equal(timingGrade(undefined), 'miss');
  assert.equal(timingGrade(250), 'late');
});

test('late, wrong, and missed notes are tracked in the out-of-100 summary', () => {
  const chart = chartWith(4);
  const results: Record<number, RiffNoteResult> = {
    0: result(0, { timingScore: 1, grade: 'perfect' }),
    1: result(1, {
      pitchCorrect: false,
      detectedMidi: 70,
      timingScore: 0,
      grade: 'wrong',
    }),
    2: result(2, { timingMs: 190, timingScore: 0, grade: 'late' }),
  };

  const summary = summarizeRiffResults(chart, results);
  assert.equal(summary.notesHit, 2);
  assert.equal(summary.notesTotal, 4);
  assert.equal(summary.pitchAccuracy, 50);
  assert.equal(summary.timingAccuracy, 25);
  assert.equal(summary.score, 41);
  assert.equal(summary.streak, 1);
});

test('perfect timing produces a 100 score and misses dilute timing', () => {
  const chart = chartWith(2);
  const perfect = summarizeRiffResults(chart, {
    0: result(0),
    1: result(1),
  });
  assert.equal(perfect.score, 100);
  assert.equal(perfect.pitchAccuracy, 100);
  assert.equal(perfect.timingAccuracy, 100);

  const oneMissed = summarizeRiffResults(chart, {
    0: result(0),
  });
  assert.equal(oneMissed.notesHit, 1);
  assert.equal(oneMissed.pitchAccuracy, 50);
  assert.equal(oneMissed.timingAccuracy, 50);
  assert.equal(oneMissed.score, 50);
});
