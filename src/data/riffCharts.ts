import type { RiffChart, RiffNote } from '../types';

/**
 * Open-string MIDI notes for standard tuning, indexed by string number.
 * 1 = high e, 2 = B, 3 = G, 4 = D, 5 = A, 6 = low E.
 */
export const OPEN_STRING_MIDI: Record<number, number> = {
  1: 64,
  2: 59,
  3: 55,
  4: 50,
  5: 45,
  6: 40,
};

export const STRING_LABELS: Record<number, string> = {
  1: 'e',
  2: 'B',
  3: 'G',
  4: 'D',
  5: 'A',
  6: 'E',
};

export const STANDARD_TUNING_LABEL = 'Standard E A D G B e';

/** Open-string MIDI values indexed by string number - 1 (1 = high e ... 6 = low E). */
export const STANDARD_TUNING_MIDI = [64, 59, 55, 50, 45, 40];

export interface RiffTuningPreset {
  id: string;
  label: string;
  openStringMidis: number[];
}

export const TUNING_PRESETS: RiffTuningPreset[] = [
  {
    id: 'standard',
    label: STANDARD_TUNING_LABEL,
    openStringMidis: STANDARD_TUNING_MIDI,
  },
  {
    id: 'drop-d',
    label: 'Drop D (D A D G B e)',
    openStringMidis: [64, 59, 55, 50, 45, 38],
  },
  {
    id: 'eb-standard',
    label: 'Eb Standard (Eb Ab Db Gb Bb eb)',
    openStringMidis: [63, 58, 54, 49, 44, 39],
  },
  {
    id: 'd-standard',
    label: 'D Standard (D G C F A D)',
    openStringMidis: [62, 57, 53, 48, 43, 38],
  },
  {
    id: 'open-g',
    label: 'Open G (D G D G B D)',
    openStringMidis: [62, 59, 55, 50, 43, 38],
  },
  {
    id: 'dadgad',
    label: 'DADGAD (D A D G A D)',
    openStringMidis: [62, 57, 55, 50, 45, 38],
  },
];

function note(
  bar: number,
  beat: number,
  string: number,
  fret: number,
  extra: Partial<RiffNote> = {},
): RiffNote {
  return {
    startBeat: (bar - 1) * 4 + beat,
    durationBeats: 1,
    midi: OPEN_STRING_MIDI[string] + fret,
    string,
    fret,
    ...extra,
  };
}

/**
 * "Ek Haseena Thi" lead line, transcribed from the Soundslice standard
 * notation + TAB screenshot supplied by the user.
 *
 * The screenshot is 24 bars in 4/4, standard tuning, using the high e, B and
 * G strings. Soundslice renders the notation an octave above sounding pitch,
 * so the TAB (not the written octave) is the source of truth here.
 *
 * Rhythm is intentionally simplified to one attack per beat. The original
 * performance is freer; the trainer keeps a steady grid so timing can be
 * measured. Slides are marked, and the matcher accepts either end of a slide.
 */
export const EK_HASEENA_THI: RiffChart = {
  id: 'ek-haseena-thi-lead',
  title: 'Ek Haseena Thi',
  artist: 'Kishore Kumar · Karz',
  source: 'Soundslice TAB screenshot (transcribed)',
  tuning: STANDARD_TUNING_LABEL,
  tempo: 100,
  timeSignature: [4, 4],
  difficulty: 'medium',
  totalBeats: 96,
  notes: [
    // 1
    note(1, 0, 1, 15),
    note(1, 1, 1, 14),
    note(1, 2, 1, 15),
    note(1, 3, 1, 14),
    // 2
    note(2, 0, 1, 12),
    note(2, 1, 1, 14),
    note(2, 2, 1, 12),
    note(2, 3, 1, 14),
    // 3
    note(3, 0, 1, 15),
    note(3, 1, 1, 14),
    note(3, 2, 1, 12),
    note(3, 3, 1, 15),
    // 4
    note(4, 0, 1, 14),
    note(4, 1, 1, 12),
    note(4, 2, 1, 14),
    note(4, 3, 1, 12),
    // 5
    note(5, 0, 1, 14),
    note(5, 1, 1, 12),
    note(5, 2, 1, 14),
    note(5, 3, 1, 12),
    // 6
    note(6, 0, 1, 10),
    note(6, 1, 1, 12),
    note(6, 2, 1, 10),
    note(6, 3, 1, 12),
    // 7
    note(7, 0, 1, 14),
    note(7, 1, 1, 12),
    note(7, 2, 1, 10),
    note(7, 3, 1, 14),
    // 8
    note(8, 0, 1, 12),
    note(8, 1, 1, 10),
    note(8, 2, 1, 12),
    note(8, 3, 1, 10),
    // 9
    note(9, 0, 1, 12),
    note(9, 1, 1, 10),
    note(9, 2, 1, 12),
    note(9, 3, 1, 10),
    // 10
    note(10, 0, 1, 8),
    note(10, 1, 1, 10),
    note(10, 2, 1, 8),
    note(10, 3, 1, 10),
    // 11
    note(11, 0, 1, 12),
    note(11, 1, 1, 10),
    note(11, 2, 1, 8),
    note(11, 3, 1, 12),
    // 12
    note(12, 0, 1, 10),
    note(12, 1, 1, 8),
    note(12, 2, 1, 7),
    note(12, 3, 1, 5),
    // 13 — TAB: 5/7 7 7 7
    note(13, 0, 1, 7, { technique: 'slide', slideFrom: 5 }),
    note(13, 1, 1, 7),
    note(13, 2, 1, 7),
    note(13, 3, 1, 7),
    // 14 — TAB: 7 7 7 7
    note(14, 0, 1, 7),
    note(14, 1, 1, 7),
    note(14, 2, 1, 7),
    note(14, 3, 1, 7),
    // 15 — TAB: e7 e8 B10 e7
    note(15, 0, 1, 7),
    note(15, 1, 1, 8),
    note(15, 2, 2, 10, { technique: 'legato' }),
    note(15, 3, 1, 7),
    // 16 — TAB: e10 e8 e7 B10
    note(16, 0, 1, 10),
    note(16, 1, 1, 8),
    note(16, 2, 1, 7),
    note(16, 3, 2, 10),
    // 17 — TAB: B7 G9 B7 B8
    note(17, 0, 2, 7),
    note(17, 1, 3, 9),
    note(17, 2, 2, 7),
    note(17, 3, 2, 8),
    // 18
    note(18, 0, 2, 7),
    note(18, 1, 3, 9),
    note(18, 2, 2, 7),
    note(18, 3, 2, 8),
    // 19
    note(19, 0, 2, 7),
    note(19, 1, 3, 9),
    note(19, 2, 2, 7),
    note(19, 3, 2, 8),
    // 20 — TAB: G9 G8/9 G9 G9 (all on the G string)
    note(20, 0, 3, 9),
    note(20, 1, 3, 9, { technique: 'slide', slideFrom: 8 }),
    note(20, 2, 3, 9),
    note(20, 3, 3, 9),
    // 21 — TAB: G6 G9 B7 G8
    note(21, 0, 3, 6),
    note(21, 1, 3, 9),
    note(21, 2, 2, 7),
    note(21, 3, 3, 8),
    // 22 — TAB: G8 G9 B7 B5/
    note(22, 0, 3, 8),
    note(22, 1, 3, 9),
    note(22, 2, 2, 7),
    note(22, 3, 2, 5, { technique: 'slide', slideTo: 7 }),
    // 23 — TAB: B7 B5, then the final bar is a rest
    note(23, 0, 2, 7, { technique: 'slide', slideFrom: 5 }),
    note(23, 2, 2, 5),
  ],
};

export const RIFF_CHARTS: RiffChart[] = [EK_HASEENA_THI];

export function riffChartById(id: string): RiffChart | null {
  return RIFF_CHARTS.find((chart) => chart.id === id) ?? null;
}
