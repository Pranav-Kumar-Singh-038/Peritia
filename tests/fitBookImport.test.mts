import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import {
  aggregateFitBookDailyNutrition,
  entryQuantityInGramsSql,
  FITBOOK_NUTRIENT_FIELDS,
  fitBookDailyNutritionSql,
  fitBookLocalDateKey,
  mealAwareFieldExpr,
} from '../src/logic/fitBookImport.ts';
import { NUTRITION_FIELD_UNITS } from '../src/logic/nutritionReceipts.ts';

function createFitBookShape() {
  const db = new DatabaseSync(':memory:');
  const nutrientColumns = FITBOOK_NUTRIENT_FIELDS.map((field) => field.fitBookField);
  const numericFoodColumns = [...new Set(['calories', ...nutrientColumns.filter((c) => c !== 'calories')])];
  db.exec(`
    CREATE TABLE foods (
      id INTEGER PRIMARY KEY,
      serving_size REAL,
      serving_unit TEXT,
      ${numericFoodColumns.map((column) => `"${column}" REAL`).join(',\n')}
    );
    CREATE TABLE diaries (
      id INTEGER PRIMARY KEY,
      food INTEGER,
      meal INTEGER,
      repeat_id INTEGER,
      created INTEGER NOT NULL,
      quantity REAL NOT NULL,
      unit TEXT NOT NULL
    );
    CREATE TABLE meals (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE meal_foods (
      id INTEGER PRIMARY KEY,
      meal INTEGER NOT NULL,
      food INTEGER NOT NULL,
      quantity REAL NOT NULL,
      unit TEXT NOT NULL
    );
  `);
  return db;
}

function insertFood(
  db: DatabaseSync,
  id: number,
  fields: Record<string, number | string | null> = {},
) {
  const nutrientEntries = Object.entries(fields).filter(
    ([key]) => key !== 'serving_size' && key !== 'serving_unit',
  );
  const columns = ['id', 'serving_size', 'serving_unit', ...nutrientEntries.map(([key]) => key)];
  const values = [
    id,
    fields.serving_size ?? 100,
    fields.serving_unit ?? 'grams',
    ...nutrientEntries.map(([, value]) => value),
  ];
  const placeholders = columns.map(() => '?').join(', ');
  db.prepare(`INSERT INTO foods (${columns.join(', ')}) VALUES (${placeholders})`).run(
    ...(values as (string | number | null)[]),
  );
}

function secondsOnLocalDay(dayOffset = 0, hour = 12): number {
  const date = new Date(2026, 11, 10 + dayOffset, hour, 0, 0);
  return Math.floor(date.getTime() / 1000);
}

test('all generated fields match canonical Peritia units', () => {
  const generatedKeys = FITBOOK_NUTRIENT_FIELDS.map((field) => field.outputKey);
  for (const key of generatedKeys) {
    assert.equal(Object.hasOwn(NUTRITION_FIELD_UNITS, key), true, key);
    assert.equal(typeof NUTRITION_FIELD_UNITS[key], 'string');
  }
});

test('aggregation preserves omitted/null/missing vs explicitly recorded zero', () => {
  const created = secondsOnLocalDay();
  const receipts = aggregateFitBookDailyNutrition(
    [
      { id: 1, created, caloriesKcal: null, proteinG: 0 },
      { id: 2, created: created + 60, caloriesKcal: null, proteinG: 0 },
    ].map((row) => {
      // Use canonical output keys for this pure aggregation check; SQL tests
      // below separately verify FitBook `protein_g` → `proteinG`.
      return row;
    }),
    FITBOOK_NUTRIENT_FIELDS,
    '2026-12-10T12:00:00.000Z',
  );
  assert.equal(receipts.length, 1);
  assert.equal(Object.hasOwn(receipts[0].payload, 'caloriesKcal'), false);
  assert.equal(Object.hasOwn(receipts[0].payload, 'proteinG'), true);
  assert.equal(receipts[0].payload.proteinG, 0);
  assert.equal(Object.hasOwn(receipts[0].payload, 'fatG'), false);
});

test('aggregation sums recorded values per local calendar day and keeps explicit zeros', () => {
  const created = secondsOnLocalDay();
  const receipts = aggregateFitBookDailyNutrition([
    { id: 1, created, caloriesKcal: 50, proteinG: 0 },
    { id: 2, created: created + 3600, caloriesKcal: 50, proteinG: null },
    { id: 3, created: secondsOnLocalDay(1), caloriesKcal: 100 },
  ]);
  assert.equal(receipts.length, 2);
  assert.equal(receipts[0].localDate, '2026-12-10');
  assert.equal(receipts[0].payload.caloriesKcal, 100);
  assert.equal(receipts[0].payload.proteinG, 0);
  assert.equal(receipts[1].localDate, '2026-12-11');
  assert.equal(receipts[1].payload.caloriesKcal, 100);
});

test('FitBook timestamps are converted to local days; seconds and milliseconds are accepted', () => {
  const local = new Date(2026, 11, 10, 23, 45, 0);
  const seconds = Math.floor(local.getTime() / 1000);
  assert.equal(fitBookLocalDateKey(seconds), '2026-12-10');
  assert.equal(fitBookLocalDateKey(seconds * 1000), '2026-12-10');
  assert.equal(fitBookLocalDateKey(local.getTime()), '2026-12-10');
  assert.equal(fitBookLocalDateKey(''), null);
  assert.equal(fitBookLocalDateKey('not-a-date'), null);
});

test('FitBook unit conversion uses source units, serving size, and serving unit', () => {
  const db = createFitBookShape();
  insertFood(db, 1, { serving_size: 50, serving_unit: 'grams' });
  const query = `SELECT ${entryQuantityInGramsSql('diaries', 'foods')} AS grams FROM diaries JOIN foods ON diaries.food = foods.id`;

  db.prepare('INSERT INTO diaries (id, food, created, quantity, unit) VALUES (1, 1, ?, ?, ?)').run(
    secondsOnLocalDay(),
    1000,
    'milligrams',
  );
  assert.equal((db.prepare(query).get() as { grams: number }).grams, 1);

  db.prepare('DELETE FROM diaries').run();
  db.prepare('INSERT INTO diaries (id, food, created, quantity, unit) VALUES (1, 1, ?, ?, ?)').run(
    secondsOnLocalDay(),
    1,
    'ounces',
  );
  assert.ok(Math.abs(((db.prepare(query).get() as { grams: number }).grams ?? 0) - 28.35) < 1e-9);

  db.prepare('DELETE FROM diaries').run();
  db.prepare('INSERT INTO diaries (id, food, created, quantity, unit) VALUES (1, 1, ?, ?, ?)').run(
    secondsOnLocalDay(),
    1,
    'serving',
  );
  assert.equal((db.prepare(query).get() as { grams: number }).grams, 50);
  db.close();
});

test('meal scaling sums component foods and applies diary meal quantity + serving scale', () => {
  const db = createFitBookShape();
  insertFood(db, 1, { calories: 100, protein_g: 10 }); // per 100g
  db.prepare('INSERT INTO meals (id, name) VALUES (1, ?)').run('Test meal');
  db.prepare('INSERT INTO meal_foods (id, meal, food, quantity, unit) VALUES (1, 1, 1, 50, ?)').run(
    'grams',
  );
  db.prepare('INSERT INTO diaries (id, meal, created, quantity, unit) VALUES (1, 1, ?, 2, ?)').run(
    secondsOnLocalDay(),
    'serving',
  );

  // Meal has 50g per meal; diary contains two meals. Each meal contributes
  // 50 kcal + 5g protein; diary quantity=2 produces 100 kcal + 10g protein.
  const rows = db.prepare(fitBookDailyNutritionSql()).all() as Record<string, number>[];
  const receipts = aggregateFitBookDailyNutrition(
    rows.map((row) => ({ ...row, id: Number(row.id), created: Number(row.created) })),
    FITBOOK_NUTRIENT_FIELDS,
  );
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].payload.caloriesKcal, 100);
  assert.equal(receipts[0].payload.proteinG, 10);
  db.close();
});

test('single-food query uses actual FitBook snake_case nutrient fields and emits canonical keys', () => {
  const db = createFitBookShape();
  insertFood(db, 1, { calories: 100, protein_g: 10, carbohydrate_g: 5, fat_g: 3 });
  db.prepare('INSERT INTO diaries (id, food, created, quantity, unit) VALUES (1, 1, ?, 50, ?)').run(
    secondsOnLocalDay(),
    'grams',
  );
  const raw = db.prepare(fitBookDailyNutritionSql()).get() as Record<string, number>;
  assert.equal(raw.proteinG, 5);
  assert.equal(raw.carbohydrateG, 2.5);
  assert.equal(raw.fatG, 1.5);
  assert.equal(raw.caloriesKcal, 50);
  db.close();
});

test('SQL builders reject unsafe identifiers', () => {
  assert.throws(() => mealAwareFieldExpr('protein_g; DROP TABLE foods'));
});
