import { OPEN_STRING_MIDI, STRING_LABELS } from '../data/riffCharts';
import type { RiffChart, RiffNote, RiffNoteGrade, RiffNoteResult, RiffTake } from '../types';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export const RIFF_MIN_TEMPO = 30;
export const RIFF_MAX_TEMPO = 200;
export const RIFF_TEMPO_STEP = 5;
export const RIFF_PERFECT_MS = 70;
export const RIFF_GOOD_MS = 160;

export function clampRiffTempo(tempo: number): number {
  if (!Number.isFinite(tempo)) return RIFF_MIN_TEMPO;
  return Math.max(RIFF_MIN_TEMPO, Math.min(RIFF_MAX_TEMPO, Math.round(tempo)));
}

export function riffTempoForChart(
  tempos: Record<string, number> | undefined,
  chartId: string,
  chartTempo: number,
): number {
  const stored = tempos?.[chartId];
  return clampRiffTempo(typeof stored === 'number' ? stored : chartTempo);
}

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function midiToNoteName(midi: number): string {
  const rounded = Math.round(midi);
  const name = NOTE_NAMES[((rounded % 12) + 12) % 12];
  const octave = Math.floor(rounded / 12) - 1;
  return `${name}${octave}`;
}

export function centsBetween(midi: number, targetMidi: number): number {
  return Math.round((midi - targetMidi) * 100);
}

export function stringLabel(string: number): string {
  return STRING_LABELS[string] ?? String(string);
}

export function midiForFret(string: number, fret: number): number {
  return (OPEN_STRING_MIDI[string] ?? 64) + fret;
}

/** Maps the user-facing 0–100 sensitivity to the native noise gate in RMS. */
export function sensitivityToMinRms(sensitivity: number): number {
  const clamped = Math.max(0, Math.min(100, sensitivity));
  // 0 => -39 dBFS (least sensitive), 100 => -85 dBFS (most sensitive).
  const gateDb = -39 - clamped * 0.46;
  return Math.pow(10, gateDb / 20);
}

export function minRmsToDb(minRms: number): number {
  return 20 * Math.log10(Math.max(minRms, 1e-9));
}

/** Fret position of a pitch on one string. Negative means below the open string. */
export function fretForMidiOnString(string: number, midi: number): number {
  return Math.round(midi) - (OPEN_STRING_MIDI[string] ?? 64);
}

export function positionLabel(string: number, fret: number): string {
  if (fret < 0) return `${stringLabel(string)} · below open`;
  if (fret === 0) return `${stringLabel(string)} · open`;
  return `${stringLabel(string)} · fret ${fret}`;
}

/** Guitar range used by the recorder: low E open to high e 24th fret. */
export const GUITAR_MIN_MIDI = 40;
export const GUITAR_MAX_MIDI = 88;

/**
 * Places a detected pitch on the guitar using the lowest available fret.
 * With standard tuning this also selects the thinnest string that can play it.
 */
export function placeMidiOnGuitar(
  midi: number,
): { midi: number; string: number; fret: number } | null {
  const rounded = Math.round(midi);
  if (rounded < GUITAR_MIN_MIDI || rounded > GUITAR_MAX_MIDI) return null;

  let best: { string: number; fret: number } | null = null;
  for (const string of [1, 2, 3, 4, 5, 6]) {
    const fret = rounded - (OPEN_STRING_MIDI[string] ?? 64);
    if (fret < 0 || fret > 24) continue;
    if (!best || fret < best.fret || (fret === best.fret && string < best.string)) {
      best = { string, fret };
    }
  }
  return best ? { midi: rounded, ...best } : null;
}

export function buildRiffChartFromNotes({
  id,
  title,
  tempo,
  notes,
  createdAt,
}: {
  id: string;
  title: string;
  tempo: number;
  notes: Array<{ midi: number; string: number; fret: number }>;
  createdAt: string;
}): RiffChart {
  const riffNotes: RiffNote[] = notes.map((note, index) => ({
    startBeat: index,
    durationBeats: 1,
    midi: note.midi,
    string: note.string,
    fret: note.fret,
  }));

  return {
    id,
    title: title.trim() || 'My riff',
    artist: 'Custom',
    source: 'Played into Peritia',
    tuning: 'Standard E A D G B e',
    tempo,
    timeSignature: [4, 4],
    difficulty: 'easy',
    custom: true,
    createdAt,
    notes: riffNotes,
    totalBeats: Math.max(4, Math.ceil(riffNotes.length / 4) * 4),
  };
}

export function slideLabel(note: RiffNote): string {
  if (note.technique !== 'slide') return String(note.fret);
  if (typeof note.slideFrom === 'number') return `${note.slideFrom}→${note.fret}`;
  if (typeof note.slideTo === 'number') return `${note.fret}→${note.slideTo}`;
  return String(note.fret);
}

export function describeNote(note: RiffNote): string {
  return `${stringLabel(note.string)} ${slideLabel(note)} · ${midiToNoteName(note.midi)}`;
}

/** Pitches that count as a correct hit for a note (slide endpoints included). */
export function acceptedMidis(note: RiffNote): number[] {
  const pitches = new Set<number>([note.midi]);
  if (typeof note.slideFrom === 'number') pitches.add(midiForFret(note.string, note.slideFrom));
  if (typeof note.slideTo === 'number') pitches.add(midiForFret(note.string, note.slideTo));
  return [...pitches];
}

export function isPitchAccepted(note: RiffNote, detectedMidi: number): boolean {
  return acceptedMidis(note).includes(Math.round(detectedMidi));
}

export function timingGrade(timingMs: number | undefined): RiffNoteResult['grade'] {
  if (timingMs === undefined) return 'miss';
  const abs = Math.abs(timingMs);
  if (abs <= RIFF_PERFECT_MS) return 'perfect';
  if (abs <= RIFF_GOOD_MS) return 'good';
  return 'late';
}

export function riffNoteGrade(
  timingMs: number | undefined,
  pitchCorrect: boolean,
): RiffNoteGrade {
  if (!pitchCorrect) return 'wrong';
  return timingGrade(timingMs);
}

export interface RiffSummary {
  pitchAccuracy: number;
  timingAccuracy: number;
  score: number;
  streak: number;
  notesHit: number;
  notesTotal: number;
}

export function summarizeRiffResults(
  chart: RiffChart,
  results: Record<number, RiffNoteResult>,
): RiffSummary {
  const ordered = chart.notes.map((_, index) => results[index]);
  const total = chart.notes.length;
  const hits = ordered.filter((result) => result?.pitchCorrect).length;
  const pitchAccuracy = total > 0 ? (hits / total) * 100 : 0;

  let streak = 0;
  let bestStreak = 0;
  for (const result of ordered) {
    if (result?.pitchCorrect) {
      streak += 1;
      bestStreak = Math.max(bestStreak, streak);
    } else {
      streak = 0;
    }
  }

  const timingScores = ordered
    .filter((result) => result?.pitchCorrect && result.timingScore > 0)
    .map((result) => result!.timingScore);
  // Timing is averaged across every chart note, so skipped notes dilute the
  // timing component instead of being excluded from it.
  const timingAccuracy =
    total === 0
      ? 0
      : (timingScores.reduce((sum, value) => sum + value, 0) / total) * 100;

  const score = Math.round(pitchAccuracy * 0.65 + timingAccuracy * 0.35);

  return {
    pitchAccuracy,
    timingAccuracy,
    score,
    streak: bestStreak,
    notesHit: hits,
    notesTotal: total,
  };
}

export function takeSummary(take: RiffTake): string {
  if (take.mode === 'follow') {
    const speed =
      typeof take.averageBpm === 'number'
        ? ` · ${Math.round(take.averageBpm)} BPM`
        : '';
    return `Follow · ${Math.round(take.pitchAccuracy)}% accuracy${speed}`;
  }
  return `${take.mode === 'learn' ? 'Learn' : 'Perform'} · ${take.tempo} BPM · ${Math.round(
    take.pitchAccuracy,
  )}% pitch`;
}

export function formatTimingMs(ms: number | undefined): string {
  if (ms === undefined) return '—';
  const rounded = Math.round(ms);
  return `${rounded > 0 ? '+' : ''}${rounded} ms`;
}
