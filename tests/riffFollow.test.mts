import assert from 'node:assert/strict';
import test from 'node:test';
import type { RiffChart, RiffNote } from '../src/types.ts';
import {
  FOLLOW_LOOKAHEAD_NOTES,
  createFollowRun,
  finishFollowRun,
  processFollowNote,
  recordFollowNoteEnd,
  restartFollowBar,
  skipFollowNote,
  summarizeFollowRun,
} from '../src/logic/riffFollow.ts';
import { takeSummary } from '../src/logic/riff.ts';

function makeChart(notes: RiffNote[], overrides: Partial<RiffChart> = {}): RiffChart {
  return {
    id: 'follow-test',
    title: 'Follow test',
    artist: 'Test',
    source: 'Test',
    tuning: 'Standard E A D G B e',
    tempo: 100,
    timeSignature: [4, 4],
    difficulty: 'easy',
    notes,
    totalBeats: Math.max(4, Math.ceil(notes.length / 4) * 4),
    ...overrides,
  };
}

function lineChart(count = 8, tempo = 100): RiffChart {
  return makeChart(
    Array.from({ length: count }, (_, index) => ({
      startBeat: index,
      durationBeats: 1,
      midi: 60 + index,
      string: 1,
      fret: index,
    })),
    { tempo },
  );
}

function play(
  chart: RiffChart,
  run: ReturnType<typeof createFollowRun>,
  notes: Array<{ midi: number; atMs: number }>,
) {
  let next = run;
  for (const note of notes) {
    next = processFollowNote(next, chart, {
      midi: note.midi,
      startMs: note.atMs,
    }).run;
  }
  return next;
}

test('clean steady playing reports accuracy and reference-relative speed separately', () => {
  const chart = lineChart(4, 100);
  const run = play(chart, createFollowRun(0, chart.id), [
    { midi: 60, atMs: 0 },
    { midi: 61, atMs: 600 },
    { midi: 62, atMs: 1200 },
    { midi: 63, atMs: 1800 },
  ]);
  const finished = finishFollowRun(run, chart, 2000);
  const summary = summarizeFollowRun(finished, chart);

  assert.equal(summary.notesHit, 4);
  assert.equal(summary.notesTotal, 4);
  assert.equal(summary.pitchAccuracy, 100);
  assert.equal(Math.round(summary.averageBpm ?? 0), 100);
  assert.equal(Math.round(summary.speedPercent ?? 0), 100);
  assert.equal(summary.skipped, 0);
  assert.equal(summary.missed, 0);
  assert.equal(summary.wrongAttempts, 0);
  assert.equal(summary.hesitationCount, 0);
  assert.equal(summary.durationMs, 2000);
});

test('slow clean playing stays at 100% accuracy and reports slower speed', () => {
  const chart = lineChart(4, 100);
  const run = play(chart, createFollowRun(0, chart.id), [
    { midi: 60, atMs: 0 },
    { midi: 61, atMs: 1200 },
    { midi: 62, atMs: 2400 },
    { midi: 63, atMs: 3600 },
  ]);
  const summary = summarizeFollowRun(finishFollowRun(run, chart, 3800), chart);

  assert.equal(summary.pitchAccuracy, 100);
  assert.equal(Math.round(summary.averageBpm ?? 0), 50);
  assert.equal(Math.round(summary.speedPercent ?? 0), 50);
  assert.equal('score' in summary, false);
});

test('per-bar speed aggregate tracks tempo changes and hesitations', () => {
  const chart = lineChart(8, 100);
  const run = play(chart, createFollowRun(0, chart.id), [
    { midi: 60, atMs: 0 },
    { midi: 61, atMs: 600 },
    { midi: 62, atMs: 1200 },
    { midi: 63, atMs: 1800 },
    { midi: 64, atMs: 3000 }, // 1200 ms transition => 50 BPM, hesitation
    { midi: 65, atMs: 4200 },
    { midi: 66, atMs: 4800 },
    { midi: 67, atMs: 5400 },
  ]);
  const summary = summarizeFollowRun(finishFollowRun(run, chart, 5600), chart);

  assert.equal(summary.pitchAccuracy, 100);
  assert.equal(summary.bars.length, 2);
  assert.equal(Math.round(summary.bars[0].averageBpm ?? 0), 100);
  assert.ok((summary.bars[1].averageBpm ?? 0) < 100);
  assert.equal(summary.hesitationCount, 2);
  assert.ok(summary.totalHesitationMs > 0);
  assert.equal(Math.round(summary.averageBpm ?? 0), 78);
});

test('very fast transitions clamp reported speed to the supported BPM range', () => {
  const chart = lineChart(2, 100);
  const run = play(chart, createFollowRun(0, chart.id), [
    { midi: 60, atMs: 0 },
    { midi: 61, atMs: 100 },
  ]);
  const summary = summarizeFollowRun(finishFollowRun(run, chart, 200), chart);
  assert.equal(summary.averageBpm, 300);
  assert.equal(summary.bars[0].averageBpm, 300);
  assert.equal(summary.speedPercent, 300);
});

test('wrong pitch is recorded without advancing, then retry can match', () => {
  const chart = lineChart(3, 100);
  const first = processFollowNote(createFollowRun(0, chart.id), chart, {
    midi: 50,
    startMs: 0,
  });
  assert.equal(first.feedback?.kind, 'wrong');
  assert.equal(first.run.cursor, 0);
  assert.equal(first.run.wrongAttempts.length, 1);
  assert.equal(first.run.results[0], undefined);

  const run = play(chart, first.run, [
    { midi: 60, atMs: 700 },
    { midi: 61, atMs: 1300 },
    { midi: 62, atMs: 1900 },
  ]);
  assert.equal(run.cursor, 3);
  const summary = summarizeFollowRun(finishFollowRun(run, chart, 1500), chart);
  assert.equal(summary.notesHit, 3);
  assert.equal(summary.pitchAccuracy, 100);
  assert.equal(summary.wrongAttempts, 1);
  assert.equal(summary.wrongNotes, 1);
  assert.equal(summary.streak, 2);
});

test('matching a later note marks intervening notes skipped within the lookahead', () => {
  const chart = lineChart(6, 100);
  assert.equal(FOLLOW_LOOKAHEAD_NOTES, 6);
  const outcome = processFollowNote(createFollowRun(0, chart.id), chart, {
    midi: 63,
    startMs: 0,
  });
  assert.equal(outcome.feedback?.kind, 'hit');
  assert.equal(outcome.run.cursor, 4);
  assert.equal(outcome.run.results[0].grade, 'skipped');
  assert.equal(outcome.run.results[1].grade, 'skipped');
  assert.equal(outcome.run.results[2].grade, 'skipped');
  assert.equal(outcome.run.results[3].grade, 'hit');
  const summary = summarizeFollowRun(finishFollowRun(outcome.run, chart, 100), chart);
  assert.equal(summary.notesHit, 1);
  assert.equal(summary.skipped, 3);
  assert.equal(summary.missed, 2);
  assert.ok(Math.abs(summary.pitchAccuracy - 100 / 6) < 1e-9);
});

test('notes outside the lookahead stay wrong instead of jumping ahead', () => {
  const chart = lineChart(10, 100);
  const outcome = processFollowNote(createFollowRun(0, chart.id), chart, {
    midi: 69,
    startMs: 0,
  });
  assert.equal(outcome.feedback?.kind, 'wrong');
  assert.equal(outcome.run.cursor, 0);
  assert.equal(outcome.run.results[0], undefined);
});

test('long pauses are ignored for tempo and do not penalise the run', () => {
  const chart = lineChart(4, 100);
  const run = play(chart, createFollowRun(0, chart.id), [
    { midi: 60, atMs: 0 },
    { midi: 61, atMs: 600 },
    { midi: 62, atMs: 5600 }, // 5 second pause, ignored
    { midi: 63, atMs: 6200 },
  ]);
  const summary = summarizeFollowRun(finishFollowRun(run, chart, 6400), chart);
  assert.equal(run.results[2].intervalMs, undefined);
  assert.equal(run.results[2].localBpm, undefined);
  assert.equal(run.results[3].intervalMs, 600);
  assert.equal(Math.round(run.results[3].localBpm ?? 0), 100);
  assert.equal(Math.round(summary.averageBpm ?? 0), 100);
  assert.equal(summary.hesitationCount, 0);
  assert.equal(summary.pitchAccuracy, 100);
});

test('finalizing early marks unplayed notes missed and preserves wrong pitches', () => {
  const chart = lineChart(4, 100);
  const wrong = processFollowNote(createFollowRun(0, chart.id), chart, {
    midi: 50,
    startMs: 100,
  });
  const hit = processFollowNote(wrong.run, chart, {
    midi: 60,
    startMs: 600,
  });
  const finished = finishFollowRun(hit.run, chart, 1000);
  assert.equal(finished.completed, true);
  assert.equal(finished.results[0].grade, 'hit');
  assert.equal(finished.results[1].grade, 'missed');
  assert.equal(finished.results[2].grade, 'missed');
  assert.equal(finished.results[3].grade, 'missed');
  const summary = summarizeFollowRun(finished, chart);
  assert.equal(summary.notesHit, 1);
  assert.equal(summary.missed, 3);
  assert.equal(summary.pitchAccuracy, 25);
  assert.equal(summary.wrongAttempts, 1);
});

test('slides accept either endpoint and custom calibration shifts onsets', () => {
  const chart = makeChart([
    {
      startBeat: 0,
      durationBeats: 1,
      midi: 67, // G string open 55 + 12
      string: 3,
      fret: 12,
      technique: 'slide',
      slideFrom: 10,
    },
    { startBeat: 1, durationBeats: 1, midi: 69, string: 3, fret: 14 },
    { startBeat: 2, durationBeats: 1, midi: 71, string: 3, fret: 16 },
  ]);
  const run = createFollowRun(1000, chart.id);
  const outcome = processFollowNote(
    run,
    chart,
    { midi: 65, startMs: 1100 }, // slideFrom 10 => 55+10 = 65; 100 ms start + 80 ms calibration => onset 20 ms
    { calibrationMs: 80 },
  );
  assert.equal(outcome.feedback?.kind, 'hit');
  assert.equal(outcome.run.results[0].playedAtMs, 20);
  assert.ok(
    Math.abs(
      summarizeFollowRun(finishFollowRun(outcome.run, chart, 1500), chart)
        .pitchAccuracy -
        100 / 3,
    ) < 1e-9,
  );
});

test('manual skip advances, and restart bar clears that bar and its wrong attempts', () => {
  const chart = lineChart(8, 100);
  const run = play(chart, createFollowRun(0, chart.id), [
    { midi: 60, atMs: 0 },
    { midi: 61, atMs: 600 },
    { midi: 62, atMs: 1200 },
    { midi: 63, atMs: 1800 },
    { midi: 50, atMs: 2400 }, // wrong on bar 2 note 0
  ]);
  assert.equal(run.cursor, 4);
  const skipped = skipFollowNote(run, chart);
  assert.equal(skipped.cursor, 5);
  assert.equal(skipped.results[4].grade, 'skipped');

  const restarted = restartFollowBar(skipped, chart);
  assert.equal(restarted.cursor, 4);
  assert.equal(restarted.results[4], undefined);
  assert.equal(restarted.results[3].grade, 'hit');
  assert.equal(restarted.wrongAttempts.length, 0);
  assert.equal(restarted.lastMatchedIndex, null);
});

test('onNoteEnd duration attaches to the matched hit', () => {
  const chart = lineChart(2, 100);
  const hit = processFollowNote(createFollowRun(0, chart.id), chart, {
    midi: 60,
    startMs: 0,
  }).run;
  const ended = recordFollowNoteEnd(hit, {
    midi: 60,
    startMs: 0,
    durationMs: 420,
  });
  assert.equal(ended.results[0].durationMs, 420);
});

test('follow mode pitch matching uses the chart tuning and meter', () => {
  const dropDChart = makeChart(
    [
      {
        startBeat: 0,
        durationBeats: 1,
        midi: 40,
        string: 6,
        fret: 2,
        technique: 'slide',
        slideFrom: 0,
        slideTo: 4,
      },
      { startBeat: 1, durationBeats: 1, midi: 43, string: 6, fret: 5 },
    ],
    {
      tuning: 'Drop D (D A D G B e)',
      openStringMidis: [64, 59, 55, 50, 45, 38],
      totalBeats: 4,
    },
  );
  const dropDRun = play(dropDChart, createFollowRun(0, dropDChart.id), [
    { midi: 42, atMs: 0 }, // slide endpoint on the low D string
    { midi: 43, atMs: 600 },
  ]);
  assert.equal(dropDRun.cursor, 2);
  assert.equal(dropDRun.wrongAttempts.length, 0);

  const meterChart = makeChart(
    Array.from({ length: 6 }, (_, index) => ({
      startBeat: index,
      durationBeats: 1,
      midi: 60 + index,
      string: 1,
      fret: index,
    })),
    { timeSignature: [3, 4], totalBeats: 6 },
  );
  const partialRun = play(meterChart, createFollowRun(0, meterChart.id), [
    { midi: 60, atMs: 0 },
    { midi: 61, atMs: 600 },
    { midi: 62, atMs: 1200 },
    { midi: 63, atMs: 1900 },
  ]);
  assert.equal(partialRun.cursor, 4);
  const restarted = restartFollowBar(partialRun, meterChart);
  assert.equal(restarted.cursor, 3);
  assert.deepEqual(Object.keys(restarted.results).map(Number).sort(), [0, 1, 2]);
  const summary = summarizeFollowRun(restarted, meterChart);
  assert.equal(summary.bars.length, 2);
  assert.equal(summary.bars[0].startBeat, 0);
  assert.equal(summary.bars[0].endBeat, 3);
  assert.equal(summary.bars[1].startBeat, 3);
  assert.equal(summary.bars[1].endBeat, 6);
  assert.equal(summary.bars[1].notesTotal, 3);
});

test('takeSummary labels Follow takes and still reads legacy takes', () => {
  const chart = lineChart(2, 100);
  const summary = summarizeFollowRun(
    finishFollowRun(
      play(chart, createFollowRun(0, chart.id), [
        { midi: 60, atMs: 0 },
        { midi: 61, atMs: 500 },
      ]),
      chart,
      600,
    ),
    chart,
  );
  const followTake = {
    id: 'r1',
    chartId: chart.id,
    chartTitle: chart.title,
    mode: 'follow' as const,
    tempo: chart.tempo,
    pitchAccuracy: summary.pitchAccuracy,
    timingAccuracy: 0,
    score: Math.round(summary.pitchAccuracy),
    streak: summary.streak,
    notesHit: summary.notesHit,
    notesTotal: summary.notesTotal,
    durationMs: summary.durationMs,
    calibrationMs: 0,
    xpAwarded: 15,
    noteResults: Object.values(
      finishFollowRun(play(chart, createFollowRun(0, chart.id), [
        { midi: 60, atMs: 0 },
        { midi: 61, atMs: 500 },
      ]), chart, 600).results,
    ),
    createdAt: '2026-12-22T00:00:00.000Z',
    averageBpm: summary.averageBpm ?? undefined,
    speedPercent: summary.speedPercent ?? undefined,
  };
  assert.equal(takeSummary(followTake), 'Follow · 100% accuracy · 120 BPM');

  const legacyTake = {
    ...followTake,
    mode: 'perform' as const,
    tempo: 80,
    timingAccuracy: 90,
  };
  assert.equal(takeSummary(legacyTake), 'Perform · 80 BPM · 100% pitch');
});
