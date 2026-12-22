import assert from 'node:assert/strict';
import test from 'node:test';

import { deriveAttributes } from '../src/logic/attributes.ts';
import {
  formatNutritionValue,
  mergeReceipts,
  NUTRITION_FIELD_UNITS,
  recentNutrition,
} from '../src/logic/nutritionReceipts.ts';
import type { AppState, NutritionDailyReceipt } from '../src/types.ts';

const DAY = '2026-12-10';
const t1 = '2026-12-10T12:00:00.000Z';
const t2 = '2026-12-10T13:00:00.000Z';
const t3 = '2026-12-10T14:00:00.000Z';

function receipt(overrides: Partial<NutritionDailyReceipt> = {}): NutritionDailyReceipt {
  return {
    v: 1,
    id: 'receipt-1',
    sourceApp: 'fitbook',
    sourceRecordIds: ['1'],
    dedupeKey: `fitbook:nutrition.daily:${DAY}`,
    kind: 'nutrition.daily',
    occurredAt: DAY,
    localDate: DAY,
    recordedAt: t1,
    payload: { caloriesKcal: 100 },
    ...overrides,
  };
}

test('repeated imports are idempotent and never stack duplicates', () => {
  const original = receipt();
  const once = mergeReceipts([], [original]);
  const twice = mergeReceipts(once, [original]);
  const thrice = mergeReceipts(twice, [original]);
  assert.deepEqual(twice, once);
  assert.deepEqual(thrice, once);
  assert.equal(twice.length, 1);
  assert.equal(twice[0].payload.caloriesKcal, 100);
});

test('missing and null fields are omitted, while explicitly recorded zero remains zero', () => {
  const merged = mergeReceipts(
    [],
    [
      receipt({
        payload: { caloriesKcal: 0, proteinG: 0 },
      }),
    ],
  );
  assert.equal(Object.hasOwn(merged[0].payload, 'caloriesKcal'), true);
  assert.equal(merged[0].payload.caloriesKcal, 0);
  assert.equal(merged[0].payload.proteinG, 0); // explicit zero
  assert.equal(Object.hasOwn(merged[0].payload, 'fatG'), false); // missing
  assert.equal(formatNutritionValue(merged[0].payload.caloriesKcal), '0');
  assert.equal(formatNutritionValue(merged[0].payload.fatG), '—');

  const omitted = mergeReceipts([], [receipt({ payload: {} })]);
  assert.equal(Object.hasOwn(omitted[0].payload, 'caloriesKcal'), false);

  const invalid = receipt({ payload: { caloriesKcal: 100 } });
  const raw = { ...invalid, payload: { caloriesKcal: null, proteinG: 0 } };
  const sanitized = mergeReceipts([], [raw as unknown as NutritionDailyReceipt]);
  assert.equal(Object.hasOwn(sanitized[0].payload, 'caloriesKcal'), false);
  assert.equal(sanitized[0].payload.proteinG, 0);
});

test('canonical fields preserve units and unrecorded values are not converted to zero', () => {
  assert.equal(NUTRITION_FIELD_UNITS.caloriesKcal, 'kcal');
  assert.equal(NUTRITION_FIELD_UNITS.proteinG, 'g');
  assert.equal(NUTRITION_FIELD_UNITS.carbohydrateG, 'g');
  assert.equal(NUTRITION_FIELD_UNITS.fatG, 'g');
  assert.equal(NUTRITION_FIELD_UNITS.sodiumMg, 'mg');
  assert.equal(NUTRITION_FIELD_UNITS.vitaminDMcg, 'mcg');
  assert.equal(formatNutritionValue(undefined), '—');
  assert.equal(formatNutritionValue(null), '—');
  assert.equal(formatNutritionValue(0), '0');
});

test('local days and stale data are filtered inclusively; future and deleted data are excluded', () => {
  const old = receipt({ id: 'old', localDate: '2026-11-26', dedupeKey: 'old' });
  const cutoff = receipt({ id: 'cutoff', localDate: '2026-11-27', dedupeKey: 'cutoff' });
  const today = receipt({ id: 'today', localDate: '2026-12-10', dedupeKey: 'today' });
  const future = receipt({ id: 'future', localDate: '2026-12-11', dedupeKey: 'future' });
  const deleted = receipt({
    id: 'deleted',
    localDate: '2026-12-09',
    dedupeKey: 'deleted',
    deleted: true,
  });

  // asOf 2026-12-10, 14 inclusive days => cutoff is 2026-11-27.
  const recent = recentNutrition([old, cutoff, today, future, deleted], {
    days: 14,
    asOf: '2026-12-10',
  });
  assert.deepEqual(
    recent.map((item) => item.dedupeKey),
    ['today', 'cutoff'],
  );
  assert.equal(recentNutrition([today], { days: 14, asOf: '2026-12-24' }).length, 0); // stale
  assert.equal(recentNutrition([today], { days: 1, asOf: DAY }).length, 1);
});

test('corrected source records replace old payloads wholesale instead of shallow-merging', () => {
  const original = receipt({ recordedAt: t1, payload: { caloriesKcal: 100, proteinG: 10 } });
  const correction = receipt({
    recordedAt: t2,
    payload: { caloriesKcal: 120 }, // protein was corrected away / is no longer reported
  });
  const merged = mergeReceipts([original], [correction]);
  assert.equal(merged.length, 1);
  assert.deepEqual(merged[0].payload, { caloriesKcal: 120 });
  assert.equal(merged[0].recordedAt, t2);
});

test('source deletions are retained as tombstones and block older out-of-order upserts', () => {
  const original = receipt({ recordedAt: t1, payload: { caloriesKcal: 100 } });
  const deletion = receipt({
    recordedAt: t3,
    operation: 'delete',
    payload: {},
  });
  const olderCorrection = receipt({ recordedAt: t2, payload: { caloriesKcal: 999 } });
  const merged = mergeReceipts([original], [deletion, olderCorrection]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].deleted, true);
  assert.equal(merged[0].recordedAt, t3);
  assert.equal(recentNutrition(merged, { asOf: DAY }).length, 0);

  const deletedBeforeOlder = mergeReceipts([], [deletion, olderCorrection]);
  assert.equal(deletedBeforeOlder[0].deleted, true);
  const deletedBeforeOlderReverse = mergeReceipts([], [olderCorrection, deletion]);
  assert.deepEqual(deletedBeforeOlderReverse, deletedBeforeOlder);
});

test('out-of-order imports choose newest recordedAt regardless of merge order', () => {
  const original = receipt({ recordedAt: t1, payload: { caloriesKcal: 100 } });
  const correction = receipt({ recordedAt: t3, payload: { caloriesKcal: 300 } });
  const stale = receipt({ recordedAt: t2, payload: { caloriesKcal: 200 } });

  const fromExisting = mergeReceipts([correction], [stale, original]);
  const incomingOlderFirst = mergeReceipts([], [original, stale, correction]);
  const incomingOlderLast = mergeReceipts([], [correction, stale, original]);
  assert.equal(fromExisting[0].payload.caloriesKcal, 300);
  assert.deepEqual(incomingOlderFirst, incomingOlderLast);
  assert.equal(incomingOlderFirst[0].payload.caloriesKcal, 300);
  assert.equal(mergeReceipts([correction], [stale])[0].payload.caloriesKcal, 300);
});

test('duplicate sources dedupe by dedupeKey, not by localDate or payload', () => {
  const fitbook = receipt({ sourceApp: 'fitbook', dedupeKey: `fitbook:nutrition.daily:${DAY}` });
  const cronometer = receipt({
    id: 'cronometer-day',
    sourceApp: 'cronometer',
    dedupeKey: `cronometer:nutrition.daily:${DAY}`,
    payload: { caloriesKcal: 500 },
  });
  const sameSourceDay = receipt({
    id: 'fitbook-repeat',
    sourceApp: 'fitbook',
    dedupeKey: `fitbook:nutrition.daily:${DAY}`,
    recordedAt: t2,
    payload: { caloriesKcal: 120 },
  });

  const repeated = mergeReceipts([fitbook], [sameSourceDay]);
  assert.equal(repeated.length, 1);
  assert.equal(repeated[0].payload.caloriesKcal, 120);

  const distinctSources = mergeReceipts([], [fitbook, cronometer]);
  assert.equal(distinctSources.length, 2);
  assert.equal(recentNutrition(distinctSources, { asOf: DAY }).length, 2);
  // Display preserves separate sources; it does not silently sum duplicate nutrition.
  assert.notEqual(distinctSources[0].payload.caloriesKcal, distinctSources[1].payload.caloriesKcal);
});

test('old saved data, JSON backups, and imported receipts preserve data', () => {
  const saved = receipt({ payload: { caloriesKcal: 0, proteinG: 12 } });
  const backup = JSON.parse(JSON.stringify({ nutritionReceipts: [saved] })) as Record<
    string,
    unknown
  >;
  const restoredReceipts = Array.isArray(backup.nutritionReceipts)
    ? (backup.nutritionReceipts as NutritionDailyReceipt[])
    : [];
  const restored = mergeReceipts([], restoredReceipts);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].payload.caloriesKcal, 0);
  assert.equal(restored[0].payload.proteinG, 12);

  const legacy = JSON.parse('{}') as Record<string, unknown>;
  const legacyReceipts = Array.isArray(legacy.nutritionReceipts)
    ? (legacy.nutritionReceipts as NutritionDailyReceipt[])
    : [];
  assert.deepEqual(mergeReceipts(legacyReceipts ?? [], []), []); // old backups need no new field
  assert.deepEqual(mergeReceipts(undefined, []), []);
});

test('Vitality and all current scoring remain unchanged by nutrition.daily receipts', () => {
  const state = emptyState();
  const before = deriveAttributes(state);
  const after = deriveAttributes({
    ...state,
    nutritionReceipts: [
      receipt({ payload: { caloriesKcal: 5000, proteinG: 500 }, localDate: todayKeyForTest() }),
    ],
  });
  assert.deepEqual(after, before);
  assert.equal(after.find((attribute) => attribute.key === 'vitality')?.value, before.find(
    (attribute) => attribute.key === 'vitality',
  )?.value);
});

function emptyState(): AppState {
  return {
    version: 1,
    profile: {
      name: 'Test',
      title: 'The Unwritten',
      createdAt: t1,
      onboarded: true,
      demo: false,
    },
    settings: {
      currency: 'USD',
      hapticsEnabled: false,
      assessmentReminders: false,
      riffCalibrationMs: 80,
      riffSensitivity: 50,
      riffMinConfidence: 0.7,
      riffPitchTolerance: 60,
      riffStabilityFrames: 3,
      riffMinFreq: 70,
      riffMaxFreq: 1400,
      riffTuneStrings: [1],
      riffTuneMulti: false,
      riffFretStart: 0,
      riffFretEnd: 24,
      riffActiveChartId: '',
      riffTempos: {},
    },
    skills: [],
    activeQuests: [],
    customQuests: [],
    completions: [],
    assessments: [],
    financeCheckins: [],
    dailyCheckins: [],
    nutritionReceipts: [],
    earnedBadges: [],
    events: [],
    streak: { current: 0, longest: 0, lastActiveDate: null },
    metDemoKeys: [],
    riffTakes: [],
    customRiffs: [],
  };
}

function todayKeyForTest(): string {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
