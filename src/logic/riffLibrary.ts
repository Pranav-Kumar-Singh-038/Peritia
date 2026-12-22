import {
  RIFF_CHARTS,
  STANDARD_TUNING_LABEL,
} from '../data/riffCharts';
import type { RiffChart, RiffNote, RiffTechnique } from '../types';
import {
  beatsPerBar,
  clampRiffTempo,
  isValidOpenStringMidis,
  midiForFret,
  openStringMidisForChart,
  tuningPresetForLabel,
} from './riff';

export const RIFF_FILE_FORMAT = 'peritia.riff';
export const RIFF_FILE_VERSION = 1;

export const RIFF_MIN_FRET = 0;
export const RIFF_MAX_FRET = 24;
export const RIFF_MIN_DURATION_BEATS = 0.0625;
export const RIFF_MAX_DURATION_BEATS = 64;

const MAX_RIFF_CHARTS = 100;
const MAX_RIFF_NOTES = 2000;
const MAX_CHART_BEATS = 16384;
const MAX_TITLE_LENGTH = 80;
const MAX_META_LENGTH = 120;
const VALID_DENOMINATORS = [1, 2, 4, 8, 16];

export interface RiffLibraryItem {
  chart: RiffChart;
  /** Chart comes from a bundled data file (even when locally overridden). */
  builtIn: boolean;
  /** Bundled chart with a saved local override in customRiffs. */
  overridden: boolean;
  /** User-created or imported chart that is not bundled. */
  custom: boolean;
  canReset: boolean;
  canDelete: boolean;
}

export type RiffChartValidation =
  | { ok: true; chart: RiffChart; errors: string[] }
  | { ok: false; chart: null; errors: string[] };

export interface ValidateRiffChartOptions {
  /** Overrides the id in the input, e.g. when saving a new riff. */
  id?: string;
  /** Used when the input has no id, e.g. a minimal hand-written import. */
  fallbackId?: string;
  custom?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface ParseRiffChartOptions {
  fallbackId?: string;
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function roundBeat(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function fail(...errors: string[]): RiffChartValidation {
  return { ok: false, chart: null, errors };
}

function normalizeTechnique(value: unknown): RiffTechnique | undefined {
  return value === 'slide' || value === 'legato' || value === 'bend'
    ? value
    : undefined;
}

function validSlideFret(value: unknown): number | undefined {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= RIFF_MIN_FRET &&
    value <= RIFF_MAX_FRET
    ? value
    : undefined;
}

/**
 * Lenient normalization for persisted/saved riffs. Malformed notes are dropped;
 * a chart with no usable notes is discarded. Used by state load and imports.
 */
export function normalizeRiffChart(input: unknown): RiffChart | null {
  if (!isRecord(input)) return null;
  const id = typeof input.id === 'string' ? input.id.trim() : '';
  if (!id || id.length > MAX_META_LENGTH) return null;

  const title =
    typeof input.title === 'string' && input.title.trim()
      ? input.title.trim().slice(0, MAX_TITLE_LENGTH)
      : 'Untitled riff';
  const artist =
    typeof input.artist === 'string' && input.artist.trim()
      ? input.artist.trim().slice(0, MAX_META_LENGTH)
      : 'Unknown';
  const source =
    typeof input.source === 'string' ? input.source.trim().slice(0, MAX_META_LENGTH) : '';
  const tuning =
    typeof input.tuning === 'string' && input.tuning.trim()
      ? input.tuning.trim().slice(0, MAX_META_LENGTH)
      : STANDARD_TUNING_LABEL;
  const tempo =
    typeof input.tempo === 'number' && Number.isFinite(input.tempo)
      ? clampRiffTempo(input.tempo)
      : 100;

  let timeSignature: [number, number] = [4, 4];
  if (Array.isArray(input.timeSignature) && input.timeSignature.length === 2) {
    const numerator = input.timeSignature[0];
    const denominator = input.timeSignature[1];
    if (
      typeof numerator === 'number' &&
      Number.isInteger(numerator) &&
      numerator >= 1 &&
      numerator <= 16 &&
      typeof denominator === 'number' &&
      VALID_DENOMINATORS.includes(denominator)
    ) {
      timeSignature = [numerator, denominator];
    }
  }

  const difficulty =
    input.difficulty === 'easy' ||
    input.difficulty === 'medium' ||
    input.difficulty === 'hard'
      ? input.difficulty
      : 'easy';

  const openStringMidis = isValidOpenStringMidis(input.openStringMidis)
    ? [...input.openStringMidis]
    : openStringMidisForChart({ tuning });

  const rawNotes = Array.isArray(input.notes) ? input.notes : [];
  const indexed: Array<{ note: RiffNote; order: number }> = [];
  rawNotes.forEach((raw, order) => {
    if (!isRecord(raw)) return;
    if (!finiteNumber(raw.startBeat) || raw.startBeat < 0 || raw.startBeat > MAX_CHART_BEATS) {
      return;
    }
    if (
      typeof raw.string !== 'number' ||
      !Number.isInteger(raw.string) ||
      raw.string < 1 ||
      raw.string > 6
    ) {
      return;
    }
    if (
      typeof raw.fret !== 'number' ||
      !Number.isInteger(raw.fret) ||
      raw.fret < RIFF_MIN_FRET ||
      raw.fret > RIFF_MAX_FRET
    ) {
      return;
    }
    const durationBeats =
      finiteNumber(raw.durationBeats) &&
      raw.durationBeats >= RIFF_MIN_DURATION_BEATS &&
      raw.durationBeats <= RIFF_MAX_DURATION_BEATS
        ? roundBeat(raw.durationBeats)
        : 1;
    const technique = normalizeTechnique(raw.technique);
    const note: RiffNote = {
      startBeat: roundBeat(raw.startBeat),
      durationBeats,
      midi: midiForFret(raw.string, raw.fret, openStringMidis),
      string: raw.string,
      fret: raw.fret,
    };
    if (technique) {
      note.technique = technique;
      if (technique === 'slide') {
        const slideFrom = validSlideFret(raw.slideFrom);
        const slideTo = validSlideFret(raw.slideTo);
        if (slideFrom !== undefined) note.slideFrom = slideFrom;
        if (slideTo !== undefined) note.slideTo = slideTo;
      }
    }
    indexed.push({ note, order });
  });
  if (!indexed.length) return null;
  indexed.sort(
    (a, b) => a.note.startBeat - b.note.startBeat || a.order - b.order,
  );
  const notes = indexed.map((entry) => entry.note);

  const bpb = Math.max(1, Math.floor(timeSignature[0]));
  const lastEnd = notes.reduce(
    (max, note) => Math.max(max, note.startBeat + note.durationBeats),
    0,
  );
  const providedTotal =
    finiteNumber(input.totalBeats) &&
    input.totalBeats > 0 &&
    input.totalBeats <= MAX_CHART_BEATS
      ? input.totalBeats
      : 0;
  const requested = Math.max(lastEnd, providedTotal);
  const totalBeats = Math.max(
    bpb,
    Math.ceil((requested - 1e-9) / bpb) * bpb,
  );

  const chart: RiffChart = {
    id,
    title,
    artist,
    source,
    tuning,
    tempo,
    timeSignature,
    difficulty,
    openStringMidis,
    notes,
    totalBeats,
  };
  if (input.custom === true) chart.custom = true;
  if (typeof input.createdAt === 'string' && input.createdAt) {
    chart.createdAt = input.createdAt;
  }
  if (typeof input.updatedAt === 'string' && input.updatedAt) {
    chart.updatedAt = input.updatedAt;
  }
  return chart;
}

/** Strict validation for editor saves and single-riff imports. */
export function validateRiffChart(
  input: unknown,
  options: ValidateRiffChartOptions = {},
): RiffChartValidation {
  if (!isRecord(input)) return fail('Riff data must be a JSON object.');
  const errors: string[] = [];

  const rawId =
    options.id ??
    (typeof input.id === 'string' ? input.id.trim() : undefined) ??
    options.fallbackId?.trim() ??
    '';
  const id = rawId;
  if (!id) {
    errors.push('Riff ID is required.');
  } else if (id.length > MAX_META_LENGTH) {
    errors.push(`Riff ID must be ${MAX_META_LENGTH} characters or fewer.`);
  }

  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) {
    errors.push('Title is required.');
  } else if (title.length > MAX_TITLE_LENGTH) {
    errors.push(`Title must be ${MAX_TITLE_LENGTH} characters or fewer.`);
  }

  let artist = 'Unknown';
  if (input.artist !== undefined && input.artist !== null) {
    if (typeof input.artist !== 'string') {
      errors.push('Artist must be text.');
    } else if (input.artist.trim()) {
      artist = input.artist.trim();
      if (artist.length > MAX_META_LENGTH) {
        errors.push(`Artist must be ${MAX_META_LENGTH} characters or fewer.`);
      }
    }
  }

  let source = '';
  if (input.source !== undefined && input.source !== null) {
    if (typeof input.source !== 'string') {
      errors.push('Source must be text.');
    } else {
      source = input.source.trim();
      if (source.length > MAX_META_LENGTH) {
        errors.push(`Source must be ${MAX_META_LENGTH} characters or fewer.`);
      }
    }
  }

  let tuning = STANDARD_TUNING_LABEL;
  if (input.tuning !== undefined && input.tuning !== null) {
    if (typeof input.tuning !== 'string') {
      errors.push('Tuning must be text.');
    } else if (input.tuning.trim()) {
      tuning = input.tuning.trim();
      if (tuning.length > MAX_META_LENGTH) {
        errors.push(`Tuning must be ${MAX_META_LENGTH} characters or fewer.`);
      }
    }
  }

  let openStringMidis: number[];
  if (input.openStringMidis !== undefined && input.openStringMidis !== null) {
    if (isValidOpenStringMidis(input.openStringMidis)) {
      openStringMidis = [...input.openStringMidis];
    } else {
      errors.push('Open strings must be six integer MIDI notes between 0 and 127.');
      openStringMidis = openStringMidisForChart({ tuning });
    }
  } else {
    const preset = tuningPresetForLabel(tuning);
    openStringMidis = preset
      ? [...preset.openStringMidis]
      : openStringMidisForChart({ tuning });
  }

  let tempo = 100;
  if (input.tempo !== undefined && input.tempo !== null) {
    if (!finiteNumber(input.tempo)) {
      errors.push('Tempo must be a number.');
    } else if (input.tempo < 30 || input.tempo > 200) {
      errors.push('Tempo must be between 30 and 200 BPM.');
    } else {
      tempo = clampRiffTempo(input.tempo);
    }
  }

  let timeSignature: [number, number] = [4, 4];
  if (input.timeSignature !== undefined && input.timeSignature !== null) {
    const raw = input.timeSignature;
    if (
      !Array.isArray(raw) ||
      raw.length !== 2 ||
      !finiteNumber(raw[0]) ||
      !finiteNumber(raw[1]) ||
      !Number.isInteger(raw[0]) ||
      !Number.isInteger(raw[1])
    ) {
      errors.push('Time signature must be two whole numbers, for example 4/4.');
    } else if (raw[0] < 1 || raw[0] > 16) {
      errors.push('Time signature numerator must be between 1 and 16.');
    } else if (!VALID_DENOMINATORS.includes(raw[1])) {
      errors.push('Time signature denominator must be 1, 2, 4, 8, or 16.');
    } else {
      timeSignature = [raw[0], raw[1]];
    }
  }

  let difficulty: RiffChart['difficulty'] = 'easy';
  if (input.difficulty !== undefined && input.difficulty !== null) {
    if (
      input.difficulty === 'easy' ||
      input.difficulty === 'medium' ||
      input.difficulty === 'hard'
    ) {
      difficulty = input.difficulty;
    } else {
      errors.push('Difficulty must be easy, medium, or hard.');
    }
  }

  const rawNotes = input.notes;
  let notes: RiffNote[] = [];
  if (!Array.isArray(rawNotes)) {
    errors.push('Riff must include a notes list.');
  } else if (rawNotes.length === 0) {
    errors.push('Add at least one note before saving.');
  } else if (rawNotes.length > MAX_RIFF_NOTES) {
    errors.push(`A riff can have at most ${MAX_RIFF_NOTES} notes.`);
  } else {
    const indexed: Array<{ note: RiffNote; order: number }> = [];
    rawNotes.forEach((raw, index) => {
      const label = `Note ${index + 1}`;
      if (!isRecord(raw)) {
        errors.push(`${label}: must be an object.`);
        return;
      }
      let startBeat: number | null = null;
      if (!finiteNumber(raw.startBeat) || raw.startBeat < 0) {
        errors.push(`${label}: start beat must be 0 or greater.`);
      } else if (raw.startBeat > MAX_CHART_BEATS) {
        errors.push(`${label}: start beat is too far into the chart.`);
      } else {
        startBeat = roundBeat(raw.startBeat);
      }

      let durationBeats = 1;
      if (raw.durationBeats !== undefined && raw.durationBeats !== null) {
        if (
          !finiteNumber(raw.durationBeats) ||
          raw.durationBeats < RIFF_MIN_DURATION_BEATS ||
          raw.durationBeats > RIFF_MAX_DURATION_BEATS
        ) {
          errors.push(
            `${label}: duration must be between ${RIFF_MIN_DURATION_BEATS} and ${RIFF_MAX_DURATION_BEATS} beats.`,
          );
        } else {
          durationBeats = roundBeat(raw.durationBeats);
        }
      }

      let string: number | null = null;
      if (
        typeof raw.string !== 'number' ||
        !Number.isInteger(raw.string) ||
        raw.string < 1 ||
        raw.string > 6
      ) {
        errors.push(`${label}: string must be 1–6.`);
      } else {
        string = raw.string;
      }

      let fret: number | null = null;
      if (
        typeof raw.fret !== 'number' ||
        !Number.isInteger(raw.fret) ||
        raw.fret < RIFF_MIN_FRET ||
        raw.fret > RIFF_MAX_FRET
      ) {
        errors.push(
          `${label}: fret must be between ${RIFF_MIN_FRET} and ${RIFF_MAX_FRET}.`,
        );
      } else {
        fret = raw.fret;
      }

      let technique: RiffTechnique | undefined;
      if (
        raw.technique !== undefined &&
        raw.technique !== null &&
        raw.technique !== ''
      ) {
        if (
          raw.technique === 'slide' ||
          raw.technique === 'legato' ||
          raw.technique === 'bend'
        ) {
          technique = raw.technique;
        } else {
          errors.push(`${label}: technique must be slide, legato, or bend.`);
        }
      }

      let slideFrom: number | undefined;
      let slideTo: number | undefined;
      if (technique === 'slide') {
        const checkSlide = (value: unknown, name: string): number | undefined => {
          if (value === undefined || value === null || value === '') return undefined;
          if (
            typeof value !== 'number' ||
            !Number.isInteger(value) ||
            value < RIFF_MIN_FRET ||
            value > RIFF_MAX_FRET
          ) {
            errors.push(
              `${label}: ${name} must be a fret between ${RIFF_MIN_FRET} and ${RIFF_MAX_FRET}.`,
            );
            return undefined;
          }
          return value;
        };
        slideFrom = checkSlide(raw.slideFrom, 'slide from');
        slideTo = checkSlide(raw.slideTo, 'slide to');
      }

      if (startBeat === null || string === null || fret === null) return;
      const note: RiffNote = {
        startBeat,
        durationBeats,
        midi: midiForFret(string, fret, openStringMidis),
        string,
        fret,
      };
      if (technique) {
        note.technique = technique;
        if (technique === 'slide') {
          if (slideFrom !== undefined) note.slideFrom = slideFrom;
          if (slideTo !== undefined) note.slideTo = slideTo;
        }
      }
      indexed.push({ note, order: index });
    });
    indexed.sort(
      (a, b) => a.note.startBeat - b.note.startBeat || a.order - b.order,
    );
    notes = indexed.map((entry) => entry.note);
  }

  const bpb = Math.max(1, Math.floor(timeSignature[0]));
  const lastEnd = notes.reduce(
    (max, note) => Math.max(max, note.startBeat + note.durationBeats),
    0,
  );
  let totalBeats = Math.max(bpb, Math.ceil((lastEnd - 1e-9) / bpb) * bpb);
  if (input.totalBeats !== undefined && input.totalBeats !== null) {
    if (!finiteNumber(input.totalBeats) || input.totalBeats <= 0) {
      errors.push('Riff length must be a positive number of beats.');
    } else if (input.totalBeats > MAX_CHART_BEATS) {
      errors.push('Riff is too long.');
    } else if (input.totalBeats < lastEnd - 1e-6) {
      errors.push(
        `Riff length is shorter than the last note; it needs at least ${Math.ceil(
          lastEnd / bpb,
        )} bars.`,
      );
    } else {
      totalBeats = Math.max(
        bpb,
        Math.ceil((input.totalBeats - 1e-9) / bpb) * bpb,
      );
    }
  }
  if (totalBeats > MAX_CHART_BEATS) {
    errors.push('Riff is too long.');
  }

  if (errors.length) return fail(...errors);

  const chart: RiffChart = {
    id,
    title,
    artist,
    source,
    tuning,
    tempo,
    timeSignature,
    difficulty,
    openStringMidis,
    notes,
    totalBeats,
  };
  const custom =
    options.custom ?? (input.custom === true ? true : undefined);
  if (custom) chart.custom = true;
  const createdAt =
    options.createdAt ??
    (typeof input.createdAt === 'string' && input.createdAt
      ? input.createdAt
      : undefined);
  const updatedAt =
    options.updatedAt ??
    (typeof input.updatedAt === 'string' && input.updatedAt
      ? input.updatedAt
      : undefined);
  if (createdAt) chart.createdAt = createdAt;
  if (updatedAt) chart.updatedAt = updatedAt;
  return { ok: true, chart, errors: [] };
}

/** Normalizes saved custom riffs and bundled overrides, keeping the latest duplicate ID. */
export function normalizeRiffCharts(
  value: unknown,
  bundled: RiffChart[] = RIFF_CHARTS,
): RiffChart[] {
  if (!Array.isArray(value)) return [];
  const bundledIds = new Set(bundled.map((chart) => chart.id));
  const output: RiffChart[] = [];
  const indexById = new Map<string, number>();
  for (const raw of value) {
    const normalized = normalizeRiffChart(raw);
    if (!normalized) continue;
    const chart: RiffChart = { ...normalized };
    if (bundledIds.has(chart.id)) {
      delete chart.custom;
    } else {
      chart.custom = true;
    }
    const existingIndex = indexById.get(chart.id);
    if (existingIndex !== undefined) {
      output[existingIndex] = chart;
      continue;
    }
    if (output.length >= MAX_RIFF_CHARTS) continue;
    indexById.set(chart.id, output.length);
    output.push(chart);
  }
  return output;
}

/**
 * Merges bundled charts with persisted overrides/custom charts.
 * A custom chart with a bundled ID overrides that bundled chart in place.
 */
export function buildRiffLibrary(
  customRiffs: RiffChart[] | undefined,
  bundled: RiffChart[] = RIFF_CHARTS,
): RiffLibraryItem[] {
  const normalizedCustom = normalizeRiffCharts(customRiffs, bundled);
  const bundledIds = new Set(bundled.map((chart) => chart.id));
  const overrides = new Map<string, RiffChart>();
  for (const chart of normalizedCustom) {
    if (bundledIds.has(chart.id)) overrides.set(chart.id, chart);
  }

  const items: RiffLibraryItem[] = [];
  const emitted = new Set<string>();
  for (const bundledChart of bundled) {
    if (emitted.has(bundledChart.id)) continue;
    emitted.add(bundledChart.id);
    const override = overrides.get(bundledChart.id);
    const chart: RiffChart = override
      ? { ...override, id: bundledChart.id, custom: false }
      : {
          ...bundledChart,
          openStringMidis: openStringMidisForChart(bundledChart),
        };
    items.push({
      chart,
      builtIn: true,
      overridden: Boolean(override),
      custom: false,
      canReset: Boolean(override),
      canDelete: false,
    });
  }

  for (const chart of normalizedCustom) {
    if (bundledIds.has(chart.id) || emitted.has(chart.id)) continue;
    emitted.add(chart.id);
    items.push({
      chart: { ...chart, custom: true },
      builtIn: false,
      overridden: false,
      custom: true,
      canReset: false,
      canDelete: true,
    });
  }

  return items;
}

export function resolveActiveRiffChartId(
  activeId: string | undefined,
  customRiffs: RiffChart[] | undefined,
  bundled: RiffChart[] = RIFF_CHARTS,
): string {
  const library = buildRiffLibrary(customRiffs, bundled);
  if (activeId && library.some((item) => item.chart.id === activeId)) {
    return activeId;
  }
  return library[0]?.chart.id ?? bundled[0]?.id ?? '';
}

export function slugifyRiffTitle(title: string): string {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'riff';
}

export function riffExportFileName(chart: RiffChart): string {
  return `peritia-riff-${slugifyRiffTitle(chart.title)}.json`;
}

export function serializeRiffChartFile(
  chart: RiffChart,
  exportedAt = new Date().toISOString(),
): string {
  const normalized = normalizeRiffChart(chart) ?? chart;
  return JSON.stringify(
    {
      format: RIFF_FILE_FORMAT,
      version: RIFF_FILE_VERSION,
      exportedAt,
      chart: normalized,
    },
    null,
    2,
  );
}

/**
 * Parses a single-riff JSON export. Accepts the versioned Peritia envelope and
 * raw chart objects so hand-written riff files work too.
 */
export function parseRiffChartFile(
  json: string,
  options: ParseRiffChartOptions = {},
): RiffChartValidation {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return fail('The riff file is not valid JSON.');
  }
  if (!isRecord(parsed)) return fail('The riff file must contain a JSON object.');

  let chartInput: unknown = parsed;
  if ('format' in parsed || 'chart' in parsed) {
    if (parsed.format !== undefined && parsed.format !== RIFF_FILE_FORMAT) {
      return fail('This is not a Peritia riff file.');
    }
    if (
      parsed.version !== undefined &&
      parsed.version !== RIFF_FILE_VERSION
    ) {
      return fail(`Unsupported riff file version: ${String(parsed.version)}.`);
    }
    if (!('chart' in parsed)) {
      return fail('The riff file is missing its chart.');
    }
    chartInput = parsed.chart;
  }

  const rawTitle =
    isRecord(chartInput) && typeof chartInput.title === 'string'
      ? chartInput.title
      : '';
  const fallbackId =
    options.fallbackId ??
    (rawTitle.trim()
      ? `custom-${slugifyRiffTitle(rawTitle)}`
      : 'custom-imported');
  return validateRiffChart(chartInput, { fallbackId });
}

/** Converts 1-based bar/beat (beat may be fractional) to an absolute beat. */
export function startBeatForBarBeat(
  bar: number,
  beat: number,
  bpb: number,
): number {
  const safeBpb = Math.max(1, Math.floor(bpb));
  return roundBeat((bar - 1) * safeBpb + (beat - 1));
}

/** Converts an absolute beat to 1-based bar and beat within the bar. */
export function barBeatForStartBeat(
  startBeat: number,
  bpb: number,
): { bar: number; beat: number } {
  const safeBpb = Math.max(1, Math.floor(bpb));
  const safeBeat = Math.max(0, startBeat);
  const barIndex = Math.floor(safeBeat / safeBpb);
  return {
    bar: barIndex + 1,
    beat: roundBeat(safeBeat - barIndex * safeBpb + 1),
  };
}

/** First free half-beat slot in a bar, falling back to the bar start. */
export function nextFreeBeatInBar(
  notes: Array<{ startBeat: number }>,
  bar: number,
  bpb: number,
): number {
  const safeBpb = Math.max(1, Math.floor(bpb));
  const barStart = (bar - 1) * safeBpb;
  const occupied = new Set(notes.map((note) => roundBeat(note.startBeat)));
  for (let step = 0; step < safeBpb * 2; step += 1) {
    const candidate = barStart + step / 2;
    if (!occupied.has(roundBeat(candidate))) return roundBeat(candidate);
  }
  return roundBeat(barStart);
}
