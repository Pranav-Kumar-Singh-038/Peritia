import type { SQLiteDatabase } from 'expo-sqlite';
import type { NutritionDailyReceipt } from '../types';

export type { NutritionDailyReceipt } from '../types';

export const FITBOOK_SOURCE_APP = 'fitbook';

export interface FitBookNutrientField {
  outputKey: string;
  fitBookField: string;
}

/** Core verified FitBook fields. All values are emitted in FitBook's per-field units. */
export const FITBOOK_NUTRIENT_FIELDS = [
  { outputKey: 'caloriesKcal', fitBookField: 'calories' },
  { outputKey: 'proteinG', fitBookField: 'protein_g' },
  { outputKey: 'carbohydrateG', fitBookField: 'carbohydrate_g' },
  { outputKey: 'fatG', fitBookField: 'fat_g' },
  { outputKey: 'fiberG', fitBookField: 'fiber_g' },
  { outputKey: 'waterG', fitBookField: 'water_g' },
  { outputKey: 'sugarsG', fitBookField: 'sugars_g' },
  { outputKey: 'saturatedFatG', fitBookField: 'saturated_fats_g' },
  { outputKey: 'sodiumMg', fitBookField: 'sodium_mg' },
  { outputKey: 'calciumMg', fitBookField: 'calcium_mg' },
  { outputKey: 'ironFeMg', fitBookField: 'iron_fe_mg' },
  { outputKey: 'magnesiumMg', fitBookField: 'magnesium_mg' },
  { outputKey: 'potassiumMg', fitBookField: 'potassium_k_mg' },
  { outputKey: 'vitaminCMg', fitBookField: 'vitamin_c_mg' },
  { outputKey: 'vitaminDMcg', fitBookField: 'vitamin_d_mcg' },
] as const satisfies readonly FitBookNutrientField[];

export type FitBookNutrientFieldSelection = readonly FitBookNutrientField[];

export interface FitBookDiaryNutrientRow {
  id: number | string;
  created: number | string;
  [key: string]: number | string | null;
}

function identifier(value: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(value)) {
    throw new Error(`Unsafe FitBook SQL identifier: ${value}`);
  }
  return value;
}

/**
 * Ported from FitBook `servingGramsSql`.
 * FitBook evaluates this against `foods` / `mf_f`.
 */
export function servingGramsSql(foodsTable: string): string {
  const f = identifier(foodsTable);
  return `
  CASE
    WHEN ${f}.serving_size IS NULL THEN 100
    WHEN ${f}.serving_unit IS NULL THEN ${f}.serving_size
    WHEN ${f}.serving_unit = 'ounces' THEN ${f}.serving_size * 28.35
    WHEN ${f}.serving_unit = 'grams' THEN ${f}.serving_size
    WHEN ${f}.serving_unit = 'milliliters' THEN ${f}.serving_size
    WHEN ${f}.serving_unit = 'cups' THEN ${f}.serving_size * 250
    WHEN ${f}.serving_unit = 'tablespoons' THEN ${f}.serving_size * 15
    WHEN ${f}.serving_unit = 'teaspoons' THEN ${f}.serving_size * 5
    WHEN ${f}.serving_unit = 'pounds' THEN ${f}.serving_size * 453.592
    WHEN ${f}.serving_unit = 'serving' THEN ${f}.serving_size
    ELSE 100
  END`;
}

/** Ported from FitBook `entryQuantityInGramsSql`. */
export function entryQuantityInGramsSql(entryTable: string, foodsTable: string): string {
  const e = identifier(entryTable);
  return `
  CASE
    WHEN ${e}.unit = 'serving'
      THEN ${e}.quantity * (${servingGramsSql(foodsTable)})
    WHEN ${e}.unit IN ('grams', 'milliliters') THEN ${e}.quantity
    WHEN ${e}.unit = 'milligrams' THEN ${e}.quantity / 1000
    WHEN ${e}.unit = 'cups' THEN ${e}.quantity * 250
    WHEN ${e}.unit = 'tablespoons' THEN ${e}.quantity * 15
    WHEN ${e}.unit = 'teaspoons' THEN ${e}.quantity * 5
    WHEN ${e}.unit = 'ounces' THEN ${e}.quantity * 28.35
    WHEN ${e}.unit = 'pounds' THEN ${e}.quantity * 453.592
    WHEN ${e}.unit = 'liters' THEN ${e}.quantity * 1000
    WHEN ${e}.unit = 'kilojoules' THEN ${e}.quantity / 4.184
    ELSE ${e}.quantity
  END`;
}

/** Ported from FitBook `mealFoodsFieldSumSql`. */
export function mealFoodsFieldSumSql(
  field: string,
  mealFoodsTable = 'meal_foods',
  foodsTable = 'foods',
): string {
  const nutrient = identifier(field);
  const mf = identifier(mealFoodsTable);
  const f = identifier(foodsTable);
  return `
  SUM(
    (${entryQuantityInGramsSql(mf, f)})
    * COALESCE(${f}.${nutrient}, 0.0)
    / NULLIF((${servingGramsSql(f)}), 0.0)
  )`;
}

/** Ported from FitBook `mealAwareFieldExpr`. */
export function mealAwareFieldExpr(field: string): string {
  const nutrient = identifier(field);
  return `
  CASE
    WHEN diaries.meal IS NOT NULL THEN
      diaries.quantity * COALESCE((
        SELECT ${mealFoodsFieldSumSql(nutrient, 'mf', 'mf_f')}
        FROM meal_foods AS mf
        JOIN foods AS mf_f ON mf_f.id = mf.food
        WHERE mf.meal = diaries.meal
      ), 0.0)
    ELSE
      (${entryQuantityInGramsSql('diaries', 'foods')})
      * COALESCE(foods.${nutrient}, 0.0)
      / NULLIF((${servingGramsSql('foods')}), 0.0)
  END`;
}

export function fitBookDailyNutritionSql(
  fields: FitBookNutrientFieldSelection = FITBOOK_NUTRIENT_FIELDS,
): string {
  const nutrientSelects = fields
    .map((field) => `${mealAwareFieldExpr(field.fitBookField)} AS ${identifier(field.outputKey)}`)
    .join(',\n  ');
  return `
SELECT
  diaries.id AS id,
  diaries.created AS created${nutrientSelects ? `,\n  ${nutrientSelects}` : ''}
FROM diaries
LEFT OUTER JOIN foods ON diaries.food = foods.id
LEFT OUTER JOIN meals ON diaries.meal = meals.id
ORDER BY diaries.created ASC`;
}

/** Convert FitBook/Drift timestamps to a local-calendar-day key. */
export function fitBookLocalDateKey(created: number | string): string | null {
  let value = created;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) value = Number(trimmed);
  }

  let date: Date;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    // Drift stores SQLite DateTime values as Unix timestamps in seconds.
    // Accept milliseconds too, which some explicit exports use.
    const milliseconds = Math.abs(value) >= 1_000_000_000_000 ? value : value * 1000;
    date = new Date(milliseconds);
  } else {
    date = new Date(value);
  }
  if (Number.isNaN(date.getTime())) return null;

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function numeric(value: number | string | null | undefined): number | null {
  if (value == null || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function aggregateFitBookDailyNutrition(
  rows: FitBookDiaryNutrientRow[],
  fields: FitBookNutrientFieldSelection = FITBOOK_NUTRIENT_FIELDS,
  recordedAt = new Date().toISOString(),
): NutritionDailyReceipt[] {
  const outputKeys = fields.map((field) => field.outputKey);
  const days = new Map<
    string,
    { totals: Record<string, number>; sourceRecordIds: string[]; presentKeys: Set<string> }
  >();

  for (const row of rows) {
    const localDate = fitBookLocalDateKey(row.created);
    if (!localDate) continue;
    const day =
      days.get(localDate) ?? { totals: {}, sourceRecordIds: [], presentKeys: new Set<string>() };
    for (const key of outputKeys) {
      const value = numeric(row[key]);
      if (value == null) continue; // Omitted/null/invalid is not the same as explicit zero.
      day.totals[key] = (day.totals[key] ?? 0) + value;
      day.presentKeys.add(key);
    }
    if (row.id != null) day.sourceRecordIds.push(String(row.id));
    days.set(localDate, day);
  }

  return [...days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([localDate, day]) => ({
      v: 1,
      id: `fitbook-nutrition-${localDate}`,
      sourceApp: FITBOOK_SOURCE_APP,
      sourceRecordIds: day.sourceRecordIds,
      dedupeKey: `fitbook:nutrition.daily:${localDate}`,
      kind: 'nutrition.daily',
      occurredAt: localDate,
      localDate,
      recordedAt,
      payload: Object.fromEntries(
        outputKeys
          .filter((key) => day.presentKeys.has(key))
          .map((key) => [key, day.totals[key] ?? 0]),
      ),
      provenance: {
        source: 'FitBook',
        sourceDbSchema: 61,
        aggregation: 'local-calendar-day',
      },
    }));
}

/** Read-only FitBook import. The caller must open a copied `fitbook.sqlite`, never FitBook's live DB. */
export async function importFitBookNutritionDaily(
  db: SQLiteDatabase,
  fields: FitBookNutrientFieldSelection = FITBOOK_NUTRIENT_FIELDS,
  recordedAt = new Date().toISOString(),
): Promise<NutritionDailyReceipt[]> {
  const rows = await db.getAllAsync<FitBookDiaryNutrientRow>(fitBookDailyNutritionSql(fields));
  return aggregateFitBookDailyNutrition(rows, fields, recordedAt);
}
