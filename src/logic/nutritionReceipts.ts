import type { NutritionDailyReceipt } from '../types';
import { addDays, todayKey } from '../utils/date';

export const RECENT_NUTRITION_DAYS = 14;

export const NUTRITION_FIELD_LABELS: Record<string, string> = {
  caloriesKcal: 'Calories',
  proteinG: 'Protein',
  carbohydrateG: 'Carbohydrate',
  fatG: 'Fat',
  fiberG: 'Fiber',
  waterG: 'Water',
  sugarsG: 'Sugars',
  saturatedFatG: 'Saturated fat',
  sodiumMg: 'Sodium',
  calciumMg: 'Calcium',
  ironFeMg: 'Iron',
  magnesiumMg: 'Magnesium',
  potassiumMg: 'Potassium',
  vitaminCMg: 'Vitamin C',
  vitaminDMcg: 'Vitamin D',
};

export const NUTRITION_FIELD_UNITS: Record<string, string> = {
  caloriesKcal: 'kcal',
  proteinG: 'g',
  carbohydrateG: 'g',
  fatG: 'g',
  fiberG: 'g',
  waterG: 'g',
  sugarsG: 'g',
  saturatedFatG: 'g',
  sodiumMg: 'mg',
  calciumMg: 'mg',
  ironFeMg: 'mg',
  magnesiumMg: 'mg',
  potassiumMg: 'mg',
  vitaminCMg: 'mg',
  vitaminDMcg: 'mcg',
};

export const RECENT_NUTRITION_FIELDS = [
  'caloriesKcal',
  'proteinG',
  'carbohydrateG',
  'fatG',
  'fiberG',
  'waterG',
  'sugarsG',
  'saturatedFatG',
  'sodiumMg',
  'calciumMg',
  'ironFeMg',
  'magnesiumMg',
  'potassiumMg',
  'vitaminCMg',
  'vitaminDMcg',
] as const;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function recordedAtTime(receipt: NutritionDailyReceipt): number {
  const parsed = Date.parse(receipt.recordedAt);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function receiptKey(receipt: NutritionDailyReceipt): string {
  return receipt.dedupeKey;
}

function isValidLocalDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  const date = new Date(year, month - 1, day, 12);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

function sanitizePayload(value: unknown): Record<string, number> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const output: Record<string, number> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw !== 'number' || !Number.isFinite(raw)) continue;
    output[key] = raw; // Preserve explicit zero; omitted/null/invalid keys remain omitted.
  }
  return output;
}

function sanitizeReceipt(value: unknown): NutritionDailyReceipt | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const input = value as Partial<NutritionDailyReceipt>;
  if (input.v !== 1 || input.kind !== 'nutrition.daily') return null;
  if (typeof input.id !== 'string' || !input.id) return null;
  if (typeof input.sourceApp !== 'string' || !input.sourceApp) return null;
  if (typeof input.dedupeKey !== 'string' || !input.dedupeKey) return null;
  if (!isValidLocalDateKey(input.localDate)) return null;
  if (typeof input.recordedAt !== 'string' || Number.isNaN(Date.parse(input.recordedAt))) return null;

  const deleted = input.deleted === true || input.operation === 'delete';
  const sourceRecordIds = Array.isArray(input.sourceRecordIds)
    ? input.sourceRecordIds.filter((id): id is string => typeof id === 'string')
    : undefined;

  return {
    ...clone(input),
    id: input.id,
    sourceApp: input.sourceApp,
    dedupeKey: input.dedupeKey,
    sourceRecordIds,
    kind: 'nutrition.daily',
    v: 1,
    occurredAt:
      typeof input.occurredAt === 'string' && input.occurredAt
        ? input.occurredAt
        : input.localDate,
    localDate: input.localDate,
    recordedAt: input.recordedAt,
    payload: sanitizePayload(input.payload),
    deleted,
    operation: input.operation === 'delete' || input.operation === 'upsert' ? input.operation : undefined,
  };
}

function incomingWins(
  existing: NutritionDailyReceipt,
  incoming: NutritionDailyReceipt,
): boolean {
  // `>=` lets an explicitly merged incoming version replace an equal-timestamp
  // version while older out-of-order versions cannot overwrite newer records.
  return recordedAtTime(incoming) >= recordedAtTime(existing);
}

function sortReceipts(receipts: NutritionDailyReceipt[]): NutritionDailyReceipt[] {
  return receipts.sort((a, b) => {
    const localDate = a.localDate.localeCompare(b.localDate);
    if (localDate) return localDate;
    const recorded = recordedAtTime(a) - recordedAtTime(b);
    if (recorded) return recorded;
    return a.dedupeKey.localeCompare(b.dedupeKey);
  });
}

/**
 * Pure, idempotent merge keyed only by `dedupeKey`.
 * Corrected incoming records replace old payloads wholesale; they are not
 * shallowly merged. Newer `recordedAt` wins. Older out-of-order receipts are
 * ignored. Delete tombstones are retained to prevent older upserts resurrecting
 * a source record. Invalid records are not silently converted to zeroes.
 */
export function mergeReceipts(
  existing: readonly NutritionDailyReceipt[] | null | undefined,
  incoming: readonly NutritionDailyReceipt[] | null | undefined,
): NutritionDailyReceipt[] {
  const byKey = new Map<string, NutritionDailyReceipt>();

  for (const raw of existing ?? []) {
    const receipt = sanitizeReceipt(raw);
    if (!receipt) continue;
    const key = receiptKey(receipt);
    const current = byKey.get(key);
    if (!current || incomingWins(current, receipt)) byKey.set(key, receipt);
  }

  for (const raw of incoming ?? []) {
    const receipt = sanitizeReceipt(raw);
    if (!receipt) continue;
    const key = receiptKey(receipt);
    const current = byKey.get(key);
    if (!current || incomingWins(current, receipt)) byKey.set(key, receipt);
  }

  return sortReceipts([...byKey.values()]);
}

export interface RecentNutritionOptions {
  /** Inclusive number of local calendar days. Defaults to 14. */
  days?: number;
  /** Local `YYYY-MM-DD`. Defaults to today. */
  asOf?: string;
  /** Optional exact source app filter. */
  sourceApp?: string;
}

export function recentNutrition(
  receipts: readonly NutritionDailyReceipt[] | null | undefined,
  options: RecentNutritionOptions = {},
): NutritionDailyReceipt[] {
  const asOf = options.asOf ?? todayKey();
  const requestedDays = options.days ?? RECENT_NUTRITION_DAYS;
  const inclusiveDays = Number.isFinite(requestedDays)
    ? Math.max(1, Math.floor(requestedDays))
    : RECENT_NUTRITION_DAYS;
  const cutoff = addDays(asOf, -(inclusiveDays - 1));
  const sourceApp = options.sourceApp;

  return (receipts ?? [])
    .filter((receipt) => {
      if (receipt.deleted === true || receipt.operation === 'delete') return false;
      if (receipt.kind !== 'nutrition.daily') return false;
      if (!isValidLocalDateKey(receipt.localDate)) return false;
      if (receipt.localDate < cutoff || receipt.localDate > asOf) return false;
      if (sourceApp && receipt.sourceApp !== sourceApp) return false;
      return true;
    })
    .map((receipt) => clone(receipt))
    .sort((a, b) => {
      const localDate = b.localDate.localeCompare(a.localDate);
      if (localDate) return localDate;
      const recorded = recordedAtTime(b) - recordedAtTime(a);
      if (recorded) return recorded;
      return a.dedupeKey.localeCompare(b.dedupeKey);
    });
}

export function formatNutritionValue(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  if (value === 0) return '0';
  const rounded = Math.abs(value) >= 100 ? value.toFixed(0) : value.toFixed(1);
  return rounded.replace(/\.0$/, '');
}
