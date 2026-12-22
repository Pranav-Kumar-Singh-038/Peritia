import assert from 'node:assert/strict';
import test from 'node:test';
import type { AppState, NutritionDailyReceipt } from '../src/types.ts';

function savedReceipt(): NutritionDailyReceipt {
  return {
    v: 1,
    id: 'nutrition-1',
    sourceApp: 'fitbook',
    dedupeKey: 'fitbook:nutrition.daily:2026-12-10',
    kind: 'nutrition.daily',
    occurredAt: '2026-12-10',
    localDate: '2026-12-10',
    recordedAt: '2026-12-10T12:00:00.000Z',
    payload: { caloriesKcal: 0, proteinG: 12 },
  };
}

test('fresh/demo state, legacy saved data, and JSON backups remain compatible', async (t) => {
  t.mock.module('react-native', {
    exports: {
      Platform: {
        OS: 'test',
        select: (choices: Record<string, unknown>) =>
          choices.default ?? choices.test ?? choices.web ?? choices.native,
      },
    },
  });
  t.mock.module('expo-haptics', {
    exports: {
      notificationAsync: async () => {},
      impactAsync: async () => {},
      NotificationFeedbackType: { Success: 'success', Warning: 'warning' },
      ImpactFeedbackStyle: { Light: 'light' },
    },
  });
  t.mock.module('expo-sqlite', {
    exports: { openDatabaseAsync: async () => ({}) },
  });

  const factory = await import('../src/state/factory.ts');
  const appState = await import('../src/state/AppState.tsx');

  const fresh = factory.createFreshState('Test');
  const demo = factory.createDemoState('Test');
  assert.deepEqual(fresh.nutritionReceipts, []);
  assert.deepEqual(demo.nutritionReceipts, []);
  assert.deepEqual(fresh.settings.riffTempos, {});
  assert.deepEqual(demo.settings.riffTempos, {});

  const legacy = JSON.parse(JSON.stringify(fresh)) as Record<string, unknown>;
  delete legacy.nutritionReceipts;
  (legacy.settings as Record<string, unknown>).riffTempos = undefined;
  assert.equal(appState.isAppState(legacy), true); // no new required shape check
  assert.equal(appState.isAppState(JSON.parse(JSON.stringify(legacy))), true);
  const normalizedLegacy = appState.normalizeImported(legacy as unknown as AppState);
  assert.deepEqual(normalizedLegacy.nutritionReceipts, []);
  assert.deepEqual(normalizedLegacy.settings.riffTempos, {});

  const withTempos = JSON.parse(JSON.stringify(fresh)) as AppState;
  withTempos.settings.riffTempos = {
    'ek-haseena-thi-lead': 30,
    custom: 999,
    bad: '120' as unknown as number,
  };
  const normalizedTempos = appState.normalizeImported(withTempos);
  assert.deepEqual(normalizedTempos.settings.riffTempos, {
    'ek-haseena-thi-lead': 30,
    custom: 200,
  });

  const legacyTake = {
    id: 'riff-legacy',
    chartId: 'ek-haseena-thi-lead',
    chartTitle: 'Ek Haseena Thi',
    mode: 'perform',
    tempo: 90,
    pitchAccuracy: 82,
    timingAccuracy: 64,
    score: 76,
    streak: 12,
    notesHit: 74,
    notesTotal: 90,
    durationMs: 240000,
    calibrationMs: 80,
    xpAwarded: 15,
    noteResults: [
      {
        index: 0,
        expectedMidi: 67,
        detectedMidi: 67,
        pitchCorrect: true,
        timingMs: 20,
        timingScore: 100,
        grade: 'perfect',
      },
    ],
    createdAt: '2026-12-20T12:00:00.000Z',
  };
  const followTake = {
    ...legacyTake,
    id: 'riff-follow',
    mode: 'follow',
    pitchAccuracy: 100,
    timingAccuracy: 0,
    score: 100,
    averageBpm: 72,
    speedPercent: 72,
    wrongAttempts: [
      {
        expectedIndex: 1,
        expectedMidi: 69,
        heardMidi: 67,
        atMs: 1400,
        durationMs: 320,
      },
    ],
    skippedCount: 2,
    missedCount: 3,
    hesitationCount: 1,
    noteResults: [
      {
        index: 0,
        expectedMidi: 67,
        detectedMidi: 67,
        pitchCorrect: true,
        timingScore: 0,
        grade: 'hit',
        playedAtMs: 0,
        intervalMs: 820,
        intervalBeats: 1,
        localBpm: 73.2,
        hesitationMs: 140,
        durationMs: 410,
      },
      {
        index: 1,
        expectedMidi: 69,
        pitchCorrect: false,
        timingScore: 0,
        grade: 'skipped',
      },
    ],
  };
  const badTake = {
    id: 'riff-bad-mode',
    chartId: 'ek-haseena-thi-lead',
    chartTitle: 'Ek Haseena Thi',
    mode: 'mystery',
    tempo: 'fast',
    noteResults: [{ grade: 'hit' }, 'not-a-result'],
  };

  const backupWithReceipts = JSON.parse(
    JSON.stringify({
      ...fresh,
      nutritionReceipts: [savedReceipt()],
      riffTakes: [followTake, legacyTake, badTake, { id: 'incomplete' }, null],
    }),
  ) as AppState;
  assert.equal(appState.isAppState(backupWithReceipts), true);
  const normalizedTakes = appState.normalizeImported(backupWithReceipts).riffTakes;
  assert.equal(normalizedTakes.length, 3);
  assert.equal(normalizedTakes[0].mode, 'follow');
  assert.equal(normalizedTakes[0].timingAccuracy, 0);
  assert.equal(normalizedTakes[0].averageBpm, 72);
  assert.equal(normalizedTakes[0].speedPercent, 72);
  assert.equal(normalizedTakes[0].skippedCount, 2);
  assert.equal(normalizedTakes[0].missedCount, 3);
  assert.equal(normalizedTakes[0].hesitationCount, 1);
  assert.equal(normalizedTakes[0].wrongAttempts?.[0].durationMs, 320);
  assert.equal(normalizedTakes[0].noteResults[0].grade, 'hit');
  assert.equal(normalizedTakes[0].noteResults[0].localBpm, 73.2);
  assert.equal(normalizedTakes[0].noteResults[0].durationMs, 410);
  assert.equal(normalizedTakes[1].mode, 'perform');
  assert.equal(normalizedTakes[1].tempo, 90);
  assert.equal(normalizedTakes[1].timingAccuracy, 64);
  assert.equal(normalizedTakes[1].noteResults[0].grade, 'perfect');
  assert.equal(normalizedTakes[1].noteResults[0].timingMs, 20);
  assert.equal(normalizedTakes[2].mode, 'learn');
  assert.equal(normalizedTakes[2].tempo, 100);
  assert.equal(normalizedTakes[2].noteResults.length, 1);
  assert.equal(normalizedTakes[2].noteResults[0].grade, 'hit');
  assert.equal('averageBpm' in normalizedTakes[1], false);
  assert.equal('wrongAttempts' in normalizedTakes[1], false);
  assert.equal(appState.isAppState(backupWithReceipts), true);
  const normalizedBackup = appState.normalizeImported(backupWithReceipts);
  assert.equal(normalizedBackup.riffTakes.length, 3);
  assert.equal(normalizedBackup.nutritionReceipts.length, 1);
  assert.equal(normalizedBackup.nutritionReceipts[0].payload.caloriesKcal, 0);
  assert.equal(normalizedBackup.nutritionReceipts[0].payload.proteinG, 12);

  // Legacy custom riffs stay readable; malformed riffs are dropped and bundled
  // overrides are normalized without losing the active selection.
  const customRiff = {
    id: 'legacy-custom-riff',
    title: 'Legacy custom',
    artist: 'Custom',
    source: 'Played into Peritia',
    tuning: 'Standard E A D G B e',
    tempo: 100,
    timeSignature: [4, 4],
    difficulty: 'easy',
    custom: true,
    notes: [
      { startBeat: 0, durationBeats: 1, midi: 64, string: 1, fret: 0 },
      { startBeat: 1, durationBeats: 1, midi: 65, string: 1, fret: 1 },
    ],
    totalBeats: 4,
  };
  const bundledOverride = {
    id: 'ek-haseena-thi-lead',
    title: 'My edited take',
    artist: 'Kishore Kumar · Karz',
    source: 'Edited on device',
    tuning: 'Drop D (D A D G B e)',
    tempo: 90,
    timeSignature: [4, 4],
    difficulty: 'medium',
    custom: true,
    notes: [{ startBeat: 0, durationBeats: 1, midi: 40, string: 6, fret: 2 }],
    totalBeats: 4,
  };
  const riffBackup = JSON.parse(
    JSON.stringify({
      ...fresh,
      settings: { ...fresh.settings, riffActiveChartId: 'legacy-custom-riff' },
      customRiffs: [
        customRiff,
        bundledOverride,
        { id: 'broken-riff', title: 'Broken', notes: [] },
        null,
      ],
    }),
  ) as unknown as AppState;
  assert.equal(appState.isAppState(riffBackup), true);
  const normalizedRiffs = appState.normalizeImported(riffBackup);
  assert.equal(normalizedRiffs.customRiffs.length, 2);
  const savedCustom = normalizedRiffs.customRiffs.find(
    (chart) => chart.id === 'legacy-custom-riff',
  );
  assert.ok(savedCustom);
  assert.equal(savedCustom.custom, true);
  assert.deepEqual(savedCustom.openStringMidis, [64, 59, 55, 50, 45, 40]);
  const savedOverride = normalizedRiffs.customRiffs.find(
    (chart) => chart.id === 'ek-haseena-thi-lead',
  );
  assert.ok(savedOverride);
  assert.equal('custom' in savedOverride, false);
  assert.deepEqual(savedOverride.openStringMidis, [64, 59, 55, 50, 45, 38]);
  assert.equal(savedOverride.notes[0].midi, 40);
  assert.equal(normalizedRiffs.settings.riffActiveChartId, 'legacy-custom-riff');

  const missingActive = JSON.parse(JSON.stringify(fresh)) as AppState;
  missingActive.settings.riffActiveChartId = 'deleted-custom-riff';
  missingActive.customRiffs = [];
  assert.equal(
    appState.normalizeImported(missingActive).settings.riffActiveChartId,
    'ek-haseena-thi-lead',
  );

  // No scoring fields are added or recomputed; Vitality remains source-compatible.
  assert.equal('recentVitalsScore' in normalizedBackup, false);
  assert.equal('vitalityWeight' in normalizedBackup, false);
});
