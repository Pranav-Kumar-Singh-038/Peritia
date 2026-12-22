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

  const backupWithReceipts = JSON.parse(
    JSON.stringify({ ...fresh, nutritionReceipts: [savedReceipt()] }),
  ) as AppState;
  assert.equal(appState.isAppState(backupWithReceipts), true);
  const normalizedBackup = appState.normalizeImported(backupWithReceipts);
  assert.equal(normalizedBackup.nutritionReceipts.length, 1);
  assert.equal(normalizedBackup.nutritionReceipts[0].payload.caloriesKcal, 0);
  assert.equal(normalizedBackup.nutritionReceipts[0].payload.proteinG, 12);

  // No scoring fields are added or recomputed; Vitality remains source-compatible.
  assert.equal('recentVitalsScore' in normalizedBackup, false);
  assert.equal('vitalityWeight' in normalizedBackup, false);
});
