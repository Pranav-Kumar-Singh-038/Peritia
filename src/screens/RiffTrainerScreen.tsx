import Slider from '@react-native-community/slider';
import { LinearGradient } from 'expo-linear-gradient';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import {
  Alert,
  Animated,
  BackHandler,
  PermissionsAndroid,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  RiffAudio,
  isRiffAudioAvailable,
  type RiffNoteEvent,
} from '../../modules/riff-audio';
import { AppIcon } from '../components/AppIcon';
import { Backdrop } from '../components/Backdrop';
import { ProgressRing } from '../components/ProgressRing';
import {
  Card,
  GoldButton,
  IconBubble,
  OutlineButton,
  Pill,
  ProgressBar,
  Screen,
  SectionHeader,
  TopBar,
} from '../components/ui';
import {
  EK_HASEENA_THI,
  OPEN_STRING_MIDI,
  RIFF_CHARTS,
  STRING_LABELS,
} from '../data/riffCharts';
import {
  RIFF_MAX_TEMPO,
  RIFF_MIN_TEMPO,
  RIFF_TEMPO_STEP,
  buildRiffChartFromNotes,
  clampRiffTempo,
  formatTimingMs,
  fretForMidiOnString,
  isPitchAccepted,
  midiToFrequency,
  midiToNoteName,
  minRmsToDb,
  placeMidiOnGuitar,
  riffNoteGrade,
  riffTempoForChart,
  sensitivityToMinRms,
  slideLabel,
  stringLabel,
  summarizeRiffResults,
  type RiffSummary,
} from '../logic/riff';
import { useApp } from '../state/AppState';
import { colors, fonts, radii } from '../theme';
import type {
  AppSettings,
  RiffChart,
  RiffMode,
  RiffNote,
  RiffNoteGrade,
  RiffNoteResult,
  RiffTake,
} from '../types';
import { formatDate } from '../utils/date';
import { clamp } from '../utils/format';

const HIT_WINDOW_MS = 260;
const WRONG_WINDOW_MS = 140;
const LATE_WINDOW_MS = 500;
const FALL_BEATS = 4;
const COUNT_IN_BEATS = 4;
const DEBOUNCE_MS = 110;
const RECORD_DEBOUNCE_MS = 240;
const TUNE_SWITCH_MS = 160;
const STRING_NUMBERS = [1, 2, 3, 4, 5, 6];
const DEFAULT_TUNE_STRINGS = [1];
const INLAY_FRETS = new Set([3, 5, 7, 9, 12, 15, 17, 19, 21, 24]);
const DETECTION_DEFAULTS = {
  riffSensitivity: 50,
  riffMinConfidence: 0.7,
  riffPitchTolerance: 60,
  riffStabilityFrames: 3,
  riffMinFreq: 70,
  riffMaxFreq: 1400,
} satisfies Partial<AppSettings>;

const LANE_COLORS: Record<number, string> = {
  1: colors.gold,
  2: colors.teal,
  3: colors.violet,
  4: colors.blue,
  5: colors.rose,
  6: colors.green,
};

const GRADE_COLOR: Record<RiffNoteGrade, string> = {
  perfect: colors.gold2,
  good: colors.teal,
  late: colors.gold,
  miss: colors.rose,
  wrong: colors.rose,
};

const GRADE_LABEL: Record<RiffNoteGrade, string> = {
  perfect: 'PERFECT',
  good: 'GOOD',
  late: 'LATE',
  miss: 'MISSED',
  wrong: 'WRONG',
};

type Phase = 'lobby' | 'countin' | 'playing' | 'tune' | 'record' | 'results';

type MicStatus = 'idle' | 'starting' | 'on' | 'denied' | 'error' | 'unavailable';

interface RiffEngine {
  phase: Phase;
  mode: RiffMode;
  tempo: number;
  startTime: number;
  startedAt: number;
  cursor: number;
  learnIndex: number;
  results: Record<number, RiffNoteResult>;
  lastResultAt: number;
  lastHandledAt: number;
}

interface SavedTake {
  take: RiffTake;
  xp: number;
  levelsGained: number;
}

interface TuneDetection {
  midi: number;
  frequency: number;
  cents: number;
  confidence: number;
  rms: number;
}

interface RecordedRiffNote {
  midi: number;
  string: number;
  fret: number;
}

function createEngine(): RiffEngine {
  return {
    phase: 'lobby',
    mode: 'learn',
    tempo: EK_HASEENA_THI.tempo,
    startTime: 0,
    startedAt: 0,
    cursor: 0,
    learnIndex: 0,
    results: {},
    lastResultAt: 0,
    lastHandledAt: 0,
  };
}

function missResult(index: number, note: RiffNote): RiffNoteResult {
  return {
    index,
    expectedMidi: note.midi,
    pitchCorrect: false,
    timingScore: 0,
    grade: 'miss',
  };
}

function lateWindowForTempo(tempo: number): number {
  const beatMs = 60000 / Math.max(1, tempo);
  return Math.max(160, Math.min(LATE_WINDOW_MS, beatMs - HIT_WINDOW_MS));
}

function firstUngraded(results: Record<number, RiffNoteResult>, total: number): number {
  for (let index = 0; index < total; index += 1) {
    if (!results[index]) return index;
  }
  return total;
}

function scoreColor(score: number): string {
  if (score >= 85) return colors.green;
  if (score >= 65) return colors.gold;
  return colors.rose;
}

function scoreLabel(score: number): string {
  if (score >= 92) return 'Flawless';
  if (score >= 80) return 'Clean run';
  if (score >= 62) return 'Solid take';
  if (score >= 40) return 'Getting there';
  return 'Keep at it';
}

export function RiffTrainerScreen({
  chartId,
  onBack,
}: {
  chartId?: string;
  onBack: () => void;
}) {
  const {
    state,
    saveRiffTake,
    updateSettings,
    saveRiffChart,
    deleteRiffChart,
  } = useApp();
  const insets = useSafeAreaInsets();
  const allCharts = useMemo(
    () => [...RIFF_CHARTS, ...(state?.customRiffs ?? [])],
    [state?.customRiffs],
  );
  const [activeChartId, setActiveChartId] = useState(
    () => state?.settings.riffActiveChartId ?? chartId ?? EK_HASEENA_THI.id,
  );
  const chart = useMemo(
    () => allCharts.find((item) => item.id === activeChartId) ?? allCharts[0] ?? EK_HASEENA_THI,
    [activeChartId, allCharts],
  );
  const lanes = useMemo(
    () => [...new Set(chart.notes.map((note) => note.string))].sort((a, b) => a - b),
    [chart.notes],
  );
  const calibration = state?.settings.riffCalibrationMs ?? 80;
  const practiceTempo = riffTempoForChart(
    state?.settings.riffTempos,
    chart.id,
    chart.tempo,
  );
  const endBeat = useMemo(() => {
    const lastEnd = chart.notes.reduce(
      (max, note) => Math.max(max, note.startBeat + note.durationBeats),
      0,
    );
    return Math.min(chart.totalBeats, lastEnd + 1.5);
  }, [chart]);

  const engineRef = useRef<RiffEngine>(createEngine());
  const finishRunRef = useRef<() => void>(() => {});
  const handleNoteRef = useRef<(event: RiffNoteEvent) => void>(() => {});
  const judgementTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const countInTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const suppressUntilRef = useRef(0);
  const lastPitchRef = useRef<number | null>(null);
  const pitchClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hitFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recordPausedRef = useRef(false);
  const tuneDisplayMidiRef = useRef<number | null>(null);
  const tuneCandidateRef = useRef<{ midi: number; since: number } | null>(null);

  const [, forceRender] = useReducer((value: number) => value + 1, 0);
  const [phase, setPhase] = useState<Phase>('lobby');
  const [lastMode, setLastMode] = useState<RiffMode>('learn');
  const [micStatus, setMicStatus] = useState<MicStatus>('idle');
  const [micError, setMicError] = useState<string | null>(null);
  const [levelDb, setLevelDb] = useState(-90);
  const [detected, setDetected] = useState<{ midi: number; confidence: number } | null>(null);
  const [judgement, setJudgement] = useState<{
    grade: RiffNoteGrade;
    timingMs?: number;
    key: number;
  } | null>(null);
  const [learnIndex, setLearnIndex] = useState(0);
  const [resultCount, setResultCount] = useState(0);
  const [hitFlash, setHitFlash] = useState<{ index: number; key: number } | null>(null);
  const [tuneDetected, setTuneDetected] = useState<TuneDetection | null>(null);
  const [wrongMidi, setWrongMidi] = useState<number | null>(null);
  const [track, setTrack] = useState({ width: 0, height: 0 });
  const [summary, setSummary] = useState<RiffSummary | null>(null);
  const [saved, setSaved] = useState<SavedTake | null>(null);
  const [recordNotes, setRecordNotes] = useState<RecordedRiffNote[]>([]);
  const [recordTitle, setRecordTitle] = useState('');
  const [recordTempo, setRecordTempo] = useState(100);
  const [recordPaused, setRecordPaused] = useState(false);

  const recentTakes = useMemo(
    () => (state?.riffTakes ?? []).filter((take) => take.chartId === chart.id).slice(0, 3),
    [state?.riffTakes, chart.id],
  );
  const bestTake = useMemo(
    () =>
      (state?.riffTakes ?? [])
        .filter((take) => take.chartId === chart.id)
        .reduce<number>((best, take) => Math.max(best, take.score), 0),
    [state?.riffTakes, chart.id],
  );

  useEffect(() => {
    if (!isRiffAudioAvailable) return;
    const settings = state?.settings;
    RiffAudio.configure({
      minRms: sensitivityToMinRms(settings?.riffSensitivity ?? DETECTION_DEFAULTS.riffSensitivity),
      minConfidence: settings?.riffMinConfidence ?? DETECTION_DEFAULTS.riffMinConfidence,
      stabilityFrames: settings?.riffStabilityFrames ?? DETECTION_DEFAULTS.riffStabilityFrames,
      stabilityCents: settings?.riffPitchTolerance ?? DETECTION_DEFAULTS.riffPitchTolerance,
      minFreq: settings?.riffMinFreq ?? DETECTION_DEFAULTS.riffMinFreq,
      maxFreq: settings?.riffMaxFreq ?? DETECTION_DEFAULTS.riffMaxFreq,
    });
  }, [
    state?.settings.riffMinConfidence,
    state?.settings.riffMinFreq,
    state?.settings.riffMaxFreq,
    state?.settings.riffPitchTolerance,
    state?.settings.riffSensitivity,
    state?.settings.riffStabilityFrames,
  ]);

  const resetTuneDisplay = useCallback(() => {
    tuneDisplayMidiRef.current = null;
    tuneCandidateRef.current = null;
    setTuneDetected(null);
  }, []);

  const clearJudgement = useCallback(() => {
    if (judgementTimerRef.current) {
      clearTimeout(judgementTimerRef.current);
      judgementTimerRef.current = null;
    }
  }, []);

  const showJudgement = useCallback(
    (grade: RiffNoteGrade, timingMs?: number) => {
      clearJudgement();
      setJudgement({ grade, timingMs, key: Date.now() });
      judgementTimerRef.current = setTimeout(() => setJudgement(null), 620);
    },
    [clearJudgement],
  );

  const clearHitFlash = useCallback(() => {
    if (hitFlashTimerRef.current) {
      clearTimeout(hitFlashTimerRef.current);
      hitFlashTimerRef.current = null;
    }
    setHitFlash(null);
  }, []);

  const flashHit = useCallback((index: number) => {
    if (hitFlashTimerRef.current) clearTimeout(hitFlashTimerRef.current);
    setHitFlash({ index, key: Date.now() });
    hitFlashTimerRef.current = setTimeout(() => {
      hitFlashTimerRef.current = null;
      setHitFlash(null);
    }, 300);
  }, []);

  const clearCountIn = useCallback(() => {
    for (const timer of countInTimersRef.current) clearTimeout(timer);
    countInTimersRef.current = [];
  }, []);

  const clearFinishTimer = useCallback(() => {
    if (finishTimerRef.current) {
      clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
  }, []);

  const scheduleCountIn = useCallback(
    (startTime: number, tempo: number) => {
      clearCountIn();
      const beatMs = 60000 / tempo;
      for (let beat = 0; beat < COUNT_IN_BEATS; beat += 1) {
        const delay = Math.max(0, startTime - (COUNT_IN_BEATS - beat) * beatMs - Date.now());
        const timer = setTimeout(() => {
          RiffAudio.playTone(beat === 0 ? 1046.5 : 784, 70);
        }, delay);
        countInTimersRef.current.push(timer);
      }
    },
    [clearCountIn],
  );

  const finishRun = useCallback(() => {
    const engine = engineRef.current;
    if (
      engine.phase === 'results' ||
      engine.phase === 'lobby' ||
      engine.phase === 'tune' ||
      engine.phase === 'record'
    ) {
      return;
    }
    clearFinishTimer();
    clearCountIn();
    clearJudgement();
    clearHitFlash();
    engine.phase = 'results';
    for (let index = 0; index < chart.notes.length; index += 1) {
      if (!engine.results[index]) engine.results[index] = missResult(index, chart.notes[index]);
    }
    const noteResults = chart.notes.map((_, index) => engine.results[index]);
    const nextSummary = summarizeRiffResults(chart, engine.results);
    const result = saveRiffTake({
      chartId: chart.id,
      chartTitle: chart.title,
      mode: engine.mode,
      tempo: engine.tempo,
      pitchAccuracy: nextSummary.pitchAccuracy,
      timingAccuracy: nextSummary.timingAccuracy,
      score: nextSummary.score,
      streak: nextSummary.streak,
      notesHit: nextSummary.notesHit,
      notesTotal: nextSummary.notesTotal,
      durationMs: Math.max(0, Date.now() - engine.startedAt),
      calibrationMs: calibration,
      noteResults,
    });
    RiffAudio.stop().catch(() => {});
    setMicStatus('idle');
    setDetected(null);
    resetTuneDisplay();
    setLevelDb(-90);
    setSummary(nextSummary);
    setSaved(result);
    setPhase('results');
    forceRender();
  }, [
    calibration,
    chart,
    clearCountIn,
    clearFinishTimer,
    clearHitFlash,
    clearJudgement,
    resetTuneDisplay,
    saveRiffTake,
  ]);

  useEffect(() => {
    finishRunRef.current = finishRun;
  }, [finishRun]);

  const handleNote = useCallback(
    (event: RiffNoteEvent) => {
      const engine = engineRef.current;
      const now = Date.now();
      if (now < suppressUntilRef.current) return;
      const detectedMidi = Math.round(event.midi);

      if (engine.phase === 'record') {
        if (recordPausedRef.current) return;
        if (now - engine.lastHandledAt < RECORD_DEBOUNCE_MS) return;
        const placed = placeMidiOnGuitar(detectedMidi);
        if (!placed) return;
        engine.lastHandledAt = now;
        setRecordNotes((previous) => [...previous, placed]);
        return;
      }

      if (engine.phase !== 'playing') return;
      if (now - engine.lastHandledAt < DEBOUNCE_MS) return;

      const beatMs = 60000 / Math.max(1, engine.tempo);
      const lateWindow = engine.mode === 'learn' ? lateWindowForTempo(engine.tempo) : HIT_WINDOW_MS;
      const eventTime = event.startMs - calibration;
      let bestIndex = -1;
      let bestDelta = 0;
      for (let index = engine.cursor; index < chart.notes.length; index += 1) {
        if (engine.results[index]) continue;
        const expected = engine.startTime + chart.notes[index].startBeat * beatMs;
        const delta = eventTime - expected;
        if (delta < -HIT_WINDOW_MS) break;
        if (
          delta <= lateWindow &&
          Math.abs(delta) <= Math.max(HIT_WINDOW_MS, lateWindow) &&
          (bestIndex < 0 || Math.abs(delta) < Math.abs(bestDelta))
        ) {
          bestIndex = index;
          bestDelta = delta;
        }
      }
      if (bestIndex < 0) return;

      const note = chart.notes[bestIndex];
      const accepted = isPitchAccepted(note, detectedMidi);
      if (!accepted && Math.abs(bestDelta) > WRONG_WINDOW_MS) return;

      engine.lastHandledAt = now;
      const timingScore = accepted
        ? clamp(1 - Math.abs(bestDelta) / 220, 0, 1)
        : 0;
      const grade = riffNoteGrade(bestDelta, accepted);
      engine.results[bestIndex] = {
        index: bestIndex,
        expectedMidi: note.midi,
        detectedMidi,
        pitchCorrect: accepted,
        timingMs: Math.round(bestDelta),
        timingScore,
        grade,
      };
      engine.cursor = firstUngraded(engine.results, chart.notes.length);
      engine.learnIndex = engine.cursor;
      engine.lastResultAt = now;
      setLearnIndex(engine.cursor);
      setResultCount(Object.keys(engine.results).length);
      if (accepted) {
        setWrongMidi(null);
        flashHit(bestIndex);
      } else {
        setWrongMidi(detectedMidi);
      }
      showJudgement(grade, bestDelta);
      forceRender();
    },
    [calibration, chart.notes, flashHit, showJudgement],
  );

  useEffect(() => {
    handleNoteRef.current = handleNote;
  }, [handleNote]);

  useEffect(() => {
    const noteSub = RiffAudio.addNoteListener((event) => handleNoteRef.current(event));
    const levelSub = RiffAudio.addLevelListener((event) => {
      setLevelDb((previous) => (Math.abs(previous - event.db) < 0.8 ? previous : event.db));
      if (event.db < -65) {
        if (pitchClearTimerRef.current) {
          clearTimeout(pitchClearTimerRef.current);
          pitchClearTimerRef.current = null;
        }
        lastPitchRef.current = null;
        tuneDisplayMidiRef.current = null;
        tuneCandidateRef.current = null;
        setDetected(null);
        setTuneDetected(null);
      }
    });
    const pitchSub = RiffAudio.addPitchListener((event) => {
      const midi = Math.round(event.midi);
      const phaseNow = engineRef.current.phase;
      if (phaseNow === 'tune' || phaseNow === 'record') {
        // Hold the displayed note until a different pitch persists. This stops
        // room noise and transient harmonics from making the fretboard jump.
        const now = Date.now();
        const displayMidi = tuneDisplayMidiRef.current;
        if (displayMidi === null || midi === displayMidi) {
          tuneDisplayMidiRef.current = midi;
          tuneCandidateRef.current = null;
          setTuneDetected({
            midi,
            frequency: event.frequency,
            cents: event.cents,
            confidence: event.confidence,
            rms: event.rms,
          });
        } else {
          const candidate = tuneCandidateRef.current;
          if (!candidate || candidate.midi !== midi) {
            tuneCandidateRef.current = { midi, since: now };
          } else if (now - candidate.since >= TUNE_SWITCH_MS) {
            tuneDisplayMidiRef.current = midi;
            tuneCandidateRef.current = null;
            setTuneDetected({
              midi,
              frequency: event.frequency,
              cents: event.cents,
              confidence: event.confidence,
              rms: event.rms,
            });
          }
        }
      }
      if (lastPitchRef.current !== midi) {
        lastPitchRef.current = midi;
        setDetected({ midi, confidence: event.confidence });
      }
      // The native detector only emits stable pitches. If they stop arriving,
      // clear the stale note quickly instead of leaving it on screen.
      if (pitchClearTimerRef.current) clearTimeout(pitchClearTimerRef.current);
      pitchClearTimerRef.current = setTimeout(() => {
        lastPitchRef.current = null;
        tuneDisplayMidiRef.current = null;
        tuneCandidateRef.current = null;
        setDetected(null);
        setTuneDetected(null);
        pitchClearTimerRef.current = null;
      }, 400);
    });
    const errorSub = RiffAudio.addErrorListener((event) => {
      setMicError(event.message);
      setMicStatus('error');
    });
    return () => {
      if (pitchClearTimerRef.current) {
        clearTimeout(pitchClearTimerRef.current);
        pitchClearTimerRef.current = null;
      }
      noteSub?.remove();
      levelSub?.remove();
      pitchSub?.remove();
      errorSub?.remove();
    };
  }, []);

  useEffect(() => {
    if (phase !== 'countin' && phase !== 'playing') return;
    const interval = setInterval(() => {
      const now = Date.now();
      const engine = engineRef.current;
      if (engine.phase === 'countin' && now >= engine.startTime) {
        engine.phase = 'playing';
        setPhase('playing');
      }
      if (engine.phase === 'playing') {
        let changed = false;
        const beatMs = 60000 / Math.max(1, engine.tempo);
        const graceMs =
          engine.mode === 'learn' ? lateWindowForTempo(engine.tempo) : HIT_WINDOW_MS + 60;
        for (let index = engine.cursor; index < chart.notes.length; index += 1) {
          if (engine.results[index]) continue;
          const expected = engine.startTime + chart.notes[index].startBeat * beatMs;
          if (now - calibration > expected + graceMs) {
            engine.results[index] = missResult(index, chart.notes[index]);
            engine.lastResultAt = now;
            changed = true;
          } else {
            break;
          }
        }
        if (changed) {
          engine.cursor = firstUngraded(engine.results, chart.notes.length);
          engine.learnIndex = engine.cursor;
          setLearnIndex(engine.cursor);
          setResultCount(Object.keys(engine.results).length);
          setWrongMidi(null);
        }
        const allGraded = engine.cursor >= chart.notes.length;
        const endAt = engine.startTime + endBeat * beatMs;
        if ((allGraded && now - engine.lastResultAt > 900) || now > endAt + 1500) {
          finishRunRef.current();
          return;
        }
      }
      forceRender();
    }, 50);
    return () => clearInterval(interval);
  }, [calibration, chart.notes, endBeat, phase]);

  const ensureMic = useCallback(async (): Promise<boolean> => {
    if (RiffAudio.isRecording()) {
      setMicStatus('on');
      return true;
    }
    if (!isRiffAudioAvailable) {
      setMicStatus('unavailable');
      setMicError('The live audio module is not linked. Rebuild the Android app with npm run android.');
      return false;
    }
    setMicError(null);
    setMicStatus('starting');
    try {
      if (Platform.OS === 'android') {
        const permission = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
          {
            title: 'Microphone access',
            message:
              'Peritia listens to your guitar to score pitch and timing. Audio is processed on this device and is never uploaded.',
            buttonPositive: 'Allow',
            buttonNegative: 'Not now',
          },
        );
        if (permission !== PermissionsAndroid.RESULTS.GRANTED) {
          setMicStatus('denied');
          setMicError('Microphone permission is required for live scoring.');
          return false;
        }
      }
      await RiffAudio.start();
      setMicStatus('on');
      return true;
    } catch (error) {
      setMicStatus('error');
      setMicError(error instanceof Error ? error.message : 'Could not start the microphone.');
      return false;
    }
  }, []);

  const startRun = useCallback(
    async (mode: RiffMode) => {
      const ready = await ensureMic();
      if (!ready) return;
      clearJudgement();
      clearCountIn();
      clearFinishTimer();
      clearHitFlash();
      suppressUntilRef.current = 0;
      const now = Date.now();
      const tempo = clampRiffTempo(practiceTempo);
      const engine = engineRef.current;
      engine.phase = 'countin';
      engine.mode = mode;
      engine.tempo = tempo;
      engine.startTime = now + COUNT_IN_BEATS * (60000 / tempo);
      engine.startedAt = now;
      engine.cursor = 0;
      engine.learnIndex = 0;
      engine.results = {};
      engine.lastResultAt = 0;
      engine.lastHandledAt = 0;
      setLastMode(mode);
      setSummary(null);
      setSaved(null);
      setJudgement(null);
      setWrongMidi(null);
      setLearnIndex(0);
      setResultCount(0);
      resetTuneDisplay();
      setPhase(engine.phase);
      scheduleCountIn(engine.startTime, tempo);
      forceRender();
    },
    [
      clearCountIn,
      clearFinishTimer,
      clearHitFlash,
      clearJudgement,
      ensureMic,
      practiceTempo,
      resetTuneDisplay,
      scheduleCountIn,
    ],
  );

  const quitToLobby = useCallback(() => {
    const engine = engineRef.current;
    engine.phase = 'lobby';
    engine.mode = 'learn';
    engine.results = {};
    engine.cursor = 0;
    engine.learnIndex = 0;
    engine.startTime = 0;
    clearJudgement();
    clearCountIn();
    clearFinishTimer();
    clearHitFlash();
    setPhase('lobby');
    setSummary(null);
    setSaved(null);
    setJudgement(null);
    setWrongMidi(null);
    setLearnIndex(0);
    setResultCount(0);
    setRecordNotes([]);
    setRecordTitle('');
    setRecordTempo(100);
    setRecordPaused(false);
    recordPausedRef.current = false;
    resetTuneDisplay();
    forceRender();
  }, [
    clearCountIn,
    clearFinishTimer,
    clearHitFlash,
    clearJudgement,
    resetTuneDisplay,
  ]);

  const startTune = useCallback(async () => {
    clearJudgement();
    clearCountIn();
    clearFinishTimer();
    clearHitFlash();
    const engine = engineRef.current;
    engine.phase = 'tune';
    engine.mode = 'learn';
    engine.results = {};
    engine.cursor = 0;
    engine.learnIndex = 0;
    engine.startTime = 0;
    engine.startedAt = 0;
    setPhase('tune');
    setSummary(null);
    setSaved(null);
    setJudgement(null);
    setWrongMidi(null);
    setLearnIndex(0);
    setResultCount(0);
    resetTuneDisplay();
    forceRender();
    await ensureMic();
  }, [
    clearCountIn,
    clearFinishTimer,
    clearHitFlash,
    clearJudgement,
    ensureMic,
    resetTuneDisplay,
  ]);

  const startRecording = useCallback(async () => {
    clearJudgement();
    clearCountIn();
    clearFinishTimer();
    clearHitFlash();
    const engine = engineRef.current;
    engine.phase = 'record';
    engine.mode = 'learn';
    engine.results = {};
    engine.cursor = 0;
    engine.learnIndex = 0;
    engine.startTime = 0;
    engine.startedAt = 0;
    engine.lastHandledAt = 0;
    suppressUntilRef.current = 0;
    recordPausedRef.current = false;
    setRecordNotes([]);
    setRecordTitle(`My riff ${(state?.customRiffs.length ?? 0) + 1}`);
    setRecordTempo(100);
    setRecordPaused(false);
    setPhase('record');
    setSummary(null);
    setSaved(null);
    setJudgement(null);
    setWrongMidi(null);
    setLearnIndex(0);
    setResultCount(0);
    resetTuneDisplay();
    forceRender();
    await ensureMic();
  }, [
    clearCountIn,
    clearFinishTimer,
    clearHitFlash,
    clearJudgement,
    ensureMic,
    resetTuneDisplay,
    state?.customRiffs.length,
  ]);

  const toggleRecordPause = useCallback(() => {
    setRecordPaused((previous) => {
      const next = !previous;
      recordPausedRef.current = next;
      return next;
    });
  }, []);

  const undoRecordedNote = useCallback(() => {
    setRecordNotes((previous) => previous.slice(0, -1));
  }, []);

  const deleteRecordedNote = useCallback((index: number) => {
    setRecordNotes((previous) => previous.filter((_, itemIndex) => itemIndex !== index));
  }, []);

  const clearRecordedNotes = useCallback(() => {
    if (!recordNotes.length) return;
    Alert.alert('Clear all notes?', 'This removes every captured note in this riff.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => setRecordNotes([]) },
    ]);
  }, [recordNotes.length]);

  const saveRecording = useCallback(() => {
    if (!recordNotes.length) return;
    const nextChart = buildRiffChartFromNotes({
      id: `custom-${Date.now().toString(36)}`,
      title: recordTitle,
      tempo: recordTempo,
      notes: recordNotes,
      createdAt: new Date().toISOString(),
    });
    saveRiffChart(nextChart);
    setActiveChartId(nextChart.id);
    setRecordNotes([]);
    setRecordTitle('');
    setRecordTempo(100);
    setRecordPaused(false);
    recordPausedRef.current = false;
    resetTuneDisplay();
    setPhase('lobby');
    forceRender();
  }, [
    recordNotes,
    recordTitle,
    recordTempo,
    resetTuneDisplay,
    saveRiffChart,
  ]);

  const cancelRecording = useCallback(() => {
    if (!recordNotes.length) {
      quitToLobby();
      return;
    }
    Alert.alert('Discard this riff?', 'Your recorded notes will not be saved.', [
      { text: 'Keep recording', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: quitToLobby },
    ]);
  }, [quitToLobby, recordNotes.length]);

  useEffect(() => {
    if (phase !== 'record') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      cancelRecording();
      return true;
    });
    return () => subscription.remove();
  }, [cancelRecording, phase]);

  const selectChart = useCallback(
    (id: string) => {
      setActiveChartId(id);
      updateSettings({ riffActiveChartId: id }, { silent: true });
      clearJudgement();
      clearFinishTimer();
      setPhase('lobby');
      setSummary(null);
      setSaved(null);
      setWrongMidi(null);
      setLearnIndex(0);
      setResultCount(0);
      resetTuneDisplay();
      forceRender();
    },
    [clearFinishTimer, clearJudgement, resetTuneDisplay, updateSettings],
  );

  const confirmDeleteRiff = useCallback(
    (item: RiffChart) => {
      Alert.alert('Delete riff?', `"${item.title}" will be removed from the library.`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            deleteRiffChart(item.id);
            if (activeChartId === item.id) {
              setActiveChartId(EK_HASEENA_THI.id);
            }
          },
        },
      ]);
    },
    [activeChartId, deleteRiffChart],
  );

  const skipLearnNote = useCallback(() => {
    const engine = engineRef.current;
    if (engine.phase !== 'playing' || engine.mode !== 'learn') return;
    const index = firstUngraded(engine.results, chart.notes.length);
    if (index >= chart.notes.length) return;
    engine.results[index] = missResult(index, chart.notes[index]);
    engine.cursor = firstUngraded(engine.results, chart.notes.length);
    engine.learnIndex = engine.cursor;
    engine.lastResultAt = Date.now();
    setLearnIndex(engine.cursor);
    setResultCount(Object.keys(engine.results).length);
    setWrongMidi(null);
    forceRender();
  }, [chart.notes]);

  const playReference = useCallback((midi: number) => {
    suppressUntilRef.current = Date.now() + 900;
    RiffAudio.playTone(midiToFrequency(midi), 700);
  }, []);

  const testTone = useCallback(() => {
    RiffAudio.playTone(midiToFrequency(64), 800);
  }, []);

  const toggleMic = useCallback(async () => {
    if (micStatus === 'on') {
      await RiffAudio.stop();
      setMicStatus('idle');
      setDetected(null);
      resetTuneDisplay();
      setLevelDb(-90);
      return;
    }
    await ensureMic();
  }, [ensureMic, micStatus, resetTuneDisplay]);

  const adjustCalibration = useCallback(
    (delta: number) => {
      updateSettings({ riffCalibrationMs: clamp(calibration + delta, 0, 240) });
    },
    [calibration, updateSettings],
  );

  const setPracticeTempo = useCallback(
    (tempo: number) => {
      const next = clampRiffTempo(tempo);
      const current = state?.settings.riffTempos ?? {};
      if (current[chart.id] === next) return;
      updateSettings(
        { riffTempos: { ...current, [chart.id]: next } },
        { silent: true },
      );
    },
    [chart.id, state?.settings.riffTempos, updateSettings],
  );

  useEffect(
    () => () => {
      clearJudgement();
      clearCountIn();
      clearFinishTimer();
      clearHitFlash();
      RiffAudio.stop().catch(() => {});
    },
    [clearCountIn, clearFinishTimer, clearHitFlash, clearJudgement],
  );

  const onTrackLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setTrack((previous) =>
      previous.width === width && previous.height === height ? previous : { width, height },
    );
  }, []);

  if (phase === 'results' && summary) {
    return (
      <ResultsView
        chart={chart}
        summary={summary}
        saved={saved}
        mode={lastMode}
        tempo={saved?.take.tempo ?? engineRef.current.tempo}
        onBack={onBack}
        onReplay={() => startRun(lastMode)}
        onReview={() => quitToLobby()}
        noteResults={
          saved?.take.noteResults ??
          chart.notes.map((_, index) => engineRef.current.results[index])
        }
      />
    );
  }

  if (phase === 'record') {
    return (
      <RiffRecorderView
        notes={recordNotes}
        detected={tuneDetected}
        micStatus={micStatus}
        micError={micError}
        paused={recordPaused}
        title={recordTitle}
        tempo={recordTempo}
        onTitleChange={setRecordTitle}
        onTempoChange={setRecordTempo}
        onUndo={undoRecordedNote}
        onClear={clearRecordedNotes}
        onDelete={deleteRecordedNote}
        onTogglePause={toggleRecordPause}
        onSave={saveRecording}
        onBack={cancelRecording}
        onEnableMic={toggleMic}
      />
    );
  }

  if (phase === 'tune') {
    return (
      <TuneView
        detected={tuneDetected}
        levelDb={levelDb}
        micStatus={micStatus}
        micError={micError}
        settings={state?.settings}
        updateSettings={(next) => updateSettings(next, { silent: true })}
        onBack={quitToLobby}
        onToggleMic={toggleMic}
      />
    );
  }

  if (phase === 'countin' || phase === 'playing') {
    return (
      <GameView
        chart={chart}
        lanes={lanes}
        mode={engineRef.current.mode}
        phase={phase}
        engine={engineRef.current}
        tempo={engineRef.current.tempo}
        calibration={calibration}
        track={track}
        onTrackLayout={onTrackLayout}
        judgement={judgement}
        detected={detected}
        levelDb={levelDb}
        micStatus={micStatus}
        micError={micError}
        learnIndex={learnIndex}
        resultCount={resultCount}
        wrongMidi={wrongMidi}
        hitFlash={hitFlash}
        onQuit={quitToLobby}
        onSkip={skipLearnNote}
        onHear={() => {
          const note = chart.notes[learnIndex];
          if (note) playReference(note.midi);
        }}
      />
    );
  }

  const micOn = micStatus === 'on';
  const level = clamp((levelDb + 60) / 55, 0, 1);

  return (
    <Screen bottomPadding={40}>
      <TopBar
        title="Riff Trainer"
        subtitle="Live guitar · on-device"
        onBack={onBack}
        right={
          <Pill
            label="BETA"
            color={colors.teal}
            background={colors.tealSoft}
            border={colors.tealBorder}
          />
        }
      />

      <LinearGradient
        colors={['rgba(94,234,212,0.16)', 'rgba(18,25,36,0.96) 54%', 'rgba(14,20,29,0.98)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.hero}
      >
        <View style={styles.heroGlow} />
        <View style={styles.heroTop}>
          <IconBubble
            icon="guitar"
            size={50}
            iconSize={23}
            color={colors.teal}
            background={colors.tealSoft}
            border={colors.tealBorder}
          />
          <View style={styles.heroInfo}>
            <Text style={styles.heroTitle}>{chart.title}</Text>
            <Text style={styles.heroArtist}>{chart.artist}</Text>
            <Text style={styles.heroSource}>{chart.source}</Text>
          </View>
        </View>
        <View style={styles.heroChips}>
          <Pill label={`${chart.totalBeats / 4} BARS`} color={colors.muted} />
          <Pill label={`${chart.notes.length} NOTES`} color={colors.muted} />
          <Pill label={`${practiceTempo} BPM`} color={colors.muted} />
          <Pill label={`${lanes.length} STRINGS`} color={colors.muted} />
        </View>
        <Text style={styles.heroBody}>
          Learn and Perform both run on a beat grid at your practice tempo. Late, wrong, or
          missed notes are tracked instead of stopping the run, and every take ends with a
          score out of 100. Nothing leaves the device.
        </Text>
        {bestTake > 0 ? (
          <View style={styles.bestRow}>
            <AppIcon name="trophy" size={12} color={colors.gold} />
            <Text style={styles.bestText}>Personal best · {bestTake} score</Text>
          </View>
        ) : null}
      </LinearGradient>

      <SectionHeader title="Riff library" note={`${allCharts.length} riffs`} />
      <Card style={styles.card}>
        {allCharts.map((item, index) => {
          const active = item.id === chart.id;
          const custom = Boolean(item.custom);
          return (
            <Pressable
              key={item.id}
              onPress={() => selectChart(item.id)}
              style={({ pressed }) => [
                styles.libraryRow,
                index === allCharts.length - 1 && styles.takeRowLast,
                pressed && styles.pressed,
              ]}
            >
              <View
                style={[
                  styles.libraryIcon,
                  active && {
                    borderColor: colors.tealBorder,
                    backgroundColor: colors.tealSoft,
                  },
                ]}
              >
                <AppIcon
                  name="guitar"
                  size={15}
                  color={active ? colors.teal : colors.muted}
                />
              </View>
              <View style={styles.libraryCopy}>
                <Text style={styles.libraryTitle} numberOfLines={1}>
                  {item.title}
                </Text>
                <Text style={styles.libraryMeta} numberOfLines={1}>
                  {item.notes.length} notes · {item.tempo} BPM ·{' '}
                  {custom ? 'Custom' : 'Bundled'}
                </Text>
              </View>
              {active ? (
                <Pill
                  label="PRACTICING"
                  color={colors.teal}
                  background={colors.tealSoft}
                  border={colors.tealBorder}
                />
              ) : null}
              {custom ? (
                <Pressable
                  onPress={(event) => {
                    event.stopPropagation();
                    confirmDeleteRiff(item);
                  }}
                  hitSlop={8}
                  style={({ pressed }) => [styles.libraryDelete, pressed && styles.pressed]}
                  accessibilityLabel={`Delete ${item.title}`}
                >
                  <AppIcon name="trash" size={13} color={colors.rose} />
                </Pressable>
              ) : null}
            </Pressable>
          );
        })}
        <OutlineButton
          label="Record a new riff"
          icon="plus"
          onPress={startRecording}
          style={{ marginTop: 12 }}
        />
      </Card>

      <SectionHeader title="Input check" note="Microphone" />
      <Card style={styles.card}>
        <View style={styles.micHead}>
          <View style={[styles.micDot, micOn && styles.micDotOn]} />
          <Text style={styles.micTitle}>
            {micStatus === 'on'
              ? 'Listening'
              : micStatus === 'starting'
                ? 'Opening microphone…'
                : micStatus === 'denied'
                  ? 'Permission needed'
                  : micStatus === 'unavailable'
                    ? 'Audio module missing'
                    : micStatus === 'error'
                      ? 'Microphone error'
                      : 'Microphone off'}
          </Text>
          <Pill
            label={micOn ? `${Math.round(level * 100)}%` : 'IDLE'}
            color={micOn ? colors.green : colors.faint}
            background={micOn ? colors.greenSoft : 'rgba(255,255,255,0.04)'}
            border={micOn ? colors.greenBorder : colors.border}
          />
        </View>

        <View style={styles.meterRow}>
          {Array.from({ length: 18 }).map((_, index) => {
            const lit = micOn && index / 18 < level;
            const tint = index > 14 ? colors.rose : index > 11 ? colors.gold : colors.teal;
            return (
              <View
                key={index}
                style={[
                  styles.meterBar,
                  { height: 9 + index * 1.15 },
                  lit && { backgroundColor: tint },
                ]}
              />
            );
          })}
        </View>

        <View style={styles.detectRow}>
          <View style={styles.detectBlock}>
            <Text style={styles.detectLabel}>DETECTED</Text>
            <Text style={[styles.detectNote, { color: detected ? colors.teal : colors.faint }]}>
              {detected ? midiToNoteName(detected.midi) : '—'}
            </Text>
          </View>
          <View style={styles.detectDivider} />
          <View style={styles.detectBlock}>
            <Text style={styles.detectLabel}>STRINGS</Text>
            <Text style={styles.detectString}>{lanes.map((string) => stringLabel(string)).join(' · ')}</Text>
          </View>
          <View style={styles.detectDivider} />
          <View style={styles.detectBlock}>
            <Text style={styles.detectLabel}>TUNING</Text>
            <Text style={styles.detectString}>Standard</Text>
          </View>
        </View>

        {micError ? (
          <View style={styles.errorRow}>
            <AppIcon name="alert-triangle" size={12} color={colors.rose} />
            <Text style={styles.errorText}>{micError}</Text>
          </View>
        ) : null}

        <View style={styles.micActions}>
          <GoldButton
            label={micOn ? 'Microphone on' : micStatus === 'starting' ? 'Starting…' : 'Enable microphone'}
            icon={micOn ? 'check-circle' : 'mic'}
            onPress={toggleMic}
            disabled={micStatus === 'starting' || micStatus === 'unavailable'}
            style={{ flex: 1 }}
          />
          <OutlineButton label="Test tone" icon="volume" onPress={testTone} style={{ flex: 1 }} />
        </View>
        <Text style={styles.micHint}>
          Use the phone speaker test tone to confirm the detector sees a pitch. Headphones are
          best while playing so the mic only hears the guitar.
        </Text>
      </Card>

      <SectionHeader title="Calibration" note={`${calibration} ms`} />
      <Card style={styles.card}>
        <View style={styles.calibrationRow}>
          <Pressable
            onPress={() => adjustCalibration(-10)}
            style={({ pressed }) => [styles.stepButton, pressed && styles.pressed]}
            accessibilityLabel="Reduce latency compensation"
          >
            <AppIcon name="minus" size={15} color={colors.text} />
          </Pressable>
          <View style={styles.calibrationValue}>
            <Text style={styles.calibrationNumber}>{calibration}</Text>
            <Text style={styles.calibrationUnit}>ms input latency</Text>
          </View>
          <Pressable
            onPress={() => adjustCalibration(10)}
            style={({ pressed }) => [styles.stepButton, pressed && styles.pressed]}
            accessibilityLabel="Increase latency compensation"
          >
            <AppIcon name="plus" size={15} color={colors.text} />
          </Pressable>
        </View>
        <Text style={styles.calibrationHint}>
          Hits reading late? Raise this by 10–20 ms. Hits reading early? Lower it. 60–100 ms is
          typical for Android audio input.
        </Text>
      </Card>

      <SectionHeader title="Practice tempo" note={`${practiceTempo} BPM`} />
      <PracticeTempoCard
        tempo={practiceTempo}
        chartTempo={chart.tempo}
        onChange={setPracticeTempo}
      />

      <SectionHeader title="Choose a mode" note={`${chart.notes.length} notes`} />
      <Card style={styles.modeCard} accent={colors.teal}>
        <View style={styles.modeHead}>
          <IconBubble
            icon="target"
            size={40}
            iconSize={18}
            color={colors.teal}
            background={colors.tealSoft}
            border={colors.tealBorder}
          />
          <View style={styles.modeCopy}>
            <View style={styles.modeTitleRow}>
              <Text style={styles.modeTitle}>Learn mode</Text>
              <Pill label="GUIDED" color={colors.teal} background={colors.tealSoft} border={colors.tealBorder} />
            </View>
            <Text style={styles.modeBody}>
              Four-beat count-in, then guided practice at {practiceTempo} BPM. The line keeps
              moving when a note is late, wrong, or missed, and every note is tracked toward a
              score out of 100. Hear the current note or skip it while you learn.
            </Text>
          </View>
        </View>
        <GoldButton
          label="Start Learn mode"
          icon="play"
          onPress={() => startRun('learn')}
          disabled={micStatus === 'unavailable'}
        />
      </Card>

      <Card style={styles.modeCard} accent={colors.gold}>
        <View style={styles.modeHead}>
          <IconBubble
            icon="timer"
            size={40}
            iconSize={18}
            color={colors.gold}
            background={colors.goldSoft}
            border={colors.goldBorder}
          />
          <View style={styles.modeCopy}>
            <View style={styles.modeTitleRow}>
              <Text style={styles.modeTitle}>Perform mode</Text>
              <Pill label="TIMED" color={colors.gold} background={colors.goldSoft} border={colors.goldBorder} />
            </View>
            <Text style={styles.modeBody}>
              A four-beat count-in, then the full line scrolls at {practiceTempo} BPM. Pitch is
              65% of the score, timing 35%; late, wrong, and missed notes are all tracked. Ten
              clean takes beat one lucky one.
            </Text>
          </View>
        </View>
        <GoldButton
          label="Start Perform mode"
          icon="play"
          onPress={() => startRun('perform')}
          disabled={micStatus === 'unavailable'}
        />
      </Card>

      <Card style={styles.modeCard} accent={colors.violet}>
        <View style={styles.modeHead}>
          <IconBubble
            icon="sliders"
            size={40}
            iconSize={18}
            color={colors.violet}
            background={colors.violetSoft}
            border={colors.violetBorder}
          />
          <View style={styles.modeCopy}>
            <View style={styles.modeTitleRow}>
              <Text style={styles.modeTitle}>Tune mode</Text>
              <Pill
                label="DETECTION"
                color={colors.violet}
                background={colors.violetSoft}
                border={colors.violetBorder}
              />
            </View>
            <Text style={styles.modeBody}>
              Play a string and watch it land on the fretboard. Adjust the noise gate,
              confidence, pitch tolerance, frequency range, and fret window while the mic stays
              live.
            </Text>
          </View>
        </View>
        <OutlineButton label="Open Tune mode" icon="sliders" onPress={startTune} />
      </Card>

      <SectionHeader title="Recent takes" note={`${recentTakes.length} recent`} />
      <Card style={styles.card}>
        {recentTakes.length ? (
          recentTakes.map((take, index) => (
            <View
              key={take.id}
              style={[styles.takeRow, index === recentTakes.length - 1 && styles.takeRowLast]}
            >
              <View style={styles.takeScore}>
                <Text style={[styles.takeScoreText, { color: scoreColor(take.score) }]}>
                  {Math.round(take.score)}
                </Text>
              </View>
              <View style={styles.takeCopy}>
                <Text style={styles.takeTitle}>
                  {take.mode === 'learn' ? 'Learn' : 'Perform'} · {take.tempo} BPM
                </Text>
                <Text style={styles.takeMeta}>
                  {Math.round(take.pitchAccuracy)}% pitch
                  {take.mode === 'perform' || take.timingAccuracy > 0
                    ? ` · ${Math.round(take.timingAccuracy)}% timing`
                    : ''}{' '}
                  · {formatDate(take.createdAt, 'short')}
                </Text>
              </View>
              <Pill
                label={take.xpAwarded > 0 ? `+${take.xpAwarded} XP` : 'PRACTICE'}
                color={take.xpAwarded > 0 ? colors.gold : colors.faint}
                background={take.xpAwarded > 0 ? colors.goldSoft : 'rgba(255,255,255,0.04)'}
                border={take.xpAwarded > 0 ? colors.goldBorder : colors.border}
              />
            </View>
          ))
        ) : (
          <View style={styles.emptyTakes}>
            <AppIcon name="guitar" size={20} color={colors.faint} />
            <Text style={styles.emptyTakesText}>
              No takes yet. Your first run will appear here and count toward Guitar practice.
            </Text>
          </View>
        )}
      </Card>

      <View style={styles.footerNote}>
        <AppIcon name="info" size={12} color={colors.faint} />
        <Text style={styles.footerText}>
          Practice XP is awarded once per chart per day (10 Learn / 15 Perform). Takes feed your
          journal and quest evidence; they never certify a rank on their own.
        </Text>
      </View>
    </Screen>
  );
}

function PracticeTempoCard({
  tempo,
  chartTempo,
  onChange,
}: {
  tempo: number;
  chartTempo: number;
  onChange: (tempo: number) => void;
}) {
  const [draft, setDraft] = useState(tempo);
  useEffect(() => setDraft(tempo), [tempo]);

  const commit = (value: number) => {
    const next = clampRiffTempo(value);
    setDraft(next);
    onChange(next);
  };

  return (
    <Card style={styles.card} accent={colors.gold}>
      <View style={styles.calibrationRow}>
        <Pressable
          onPress={() => commit(tempo - RIFF_TEMPO_STEP)}
          style={({ pressed }) => [styles.stepButton, pressed && styles.pressed]}
          accessibilityLabel="Reduce practice tempo"
        >
          <AppIcon name="minus" size={15} color={colors.text} />
        </Pressable>
        <View style={styles.calibrationValue}>
          <Text style={styles.calibrationNumber}>{Math.round(draft)}</Text>
          <Text style={styles.calibrationUnit}>BPM practice · chart {chartTempo}</Text>
        </View>
        <Pressable
          onPress={() => commit(tempo + RIFF_TEMPO_STEP)}
          style={({ pressed }) => [styles.stepButton, pressed && styles.pressed]}
          accessibilityLabel="Increase practice tempo"
        >
          <AppIcon name="plus" size={15} color={colors.text} />
        </Pressable>
      </View>
      <Slider
        style={styles.slider}
        minimumValue={RIFF_MIN_TEMPO}
        maximumValue={RIFF_MAX_TEMPO}
        step={RIFF_TEMPO_STEP}
        value={draft}
        onValueChange={setDraft}
        onSlidingComplete={commit}
        minimumTrackTintColor={colors.gold}
        maximumTrackTintColor="rgba(255,255,255,0.1)"
        thumbTintColor={colors.gold}
      />
      <View style={styles.presetRow}>
        {[30, 60, 90, 120].map((preset) => {
          const active = Math.round(draft) === preset;
          return (
            <Pressable
              key={preset}
              onPress={() => commit(preset)}
              style={({ pressed }) => [
                styles.presetChip,
                active && styles.presetChipActive,
                pressed && styles.pressed,
              ]}
              accessibilityLabel={`Set practice tempo to ${preset} BPM`}
            >
              <Text style={[styles.presetChipText, active && styles.presetChipTextActive]}>
                {preset}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.calibrationHint}>
        Both Learn and Perform use this grid speed and score pitch at 65% and timing at 35%, out
        of 100. Start slow, like 30 BPM, and step up toward 120 or higher. Saved per riff; works
        from {RIFF_MIN_TEMPO} to {RIFF_MAX_TEMPO} BPM.
      </Text>
    </Card>
  );
}

function TuneView({
  detected,
  levelDb,
  micStatus,
  micError,
  settings,
  updateSettings,
  onBack,
  onToggleMic,
}: {
  detected: TuneDetection | null;
  levelDb: number;
  micStatus: MicStatus;
  micError: string | null;
  settings: AppSettings | undefined;
  updateSettings: (settings: Partial<AppSettings>) => void;
  onBack: () => void;
  onToggleMic: () => void;
}) {
  const [hold, setHold] = useState(false);
  const [heldDetection, setHeldDetection] = useState<TuneDetection | null>(null);

  const sensitivity = settings?.riffSensitivity ?? DETECTION_DEFAULTS.riffSensitivity;
  const minConfidence = settings?.riffMinConfidence ?? DETECTION_DEFAULTS.riffMinConfidence;
  const pitchTolerance = settings?.riffPitchTolerance ?? DETECTION_DEFAULTS.riffPitchTolerance;
  const stabilityFrames = settings?.riffStabilityFrames ?? DETECTION_DEFAULTS.riffStabilityFrames;
  const minFreq = settings?.riffMinFreq ?? DETECTION_DEFAULTS.riffMinFreq;
  const maxFreq = settings?.riffMaxFreq ?? DETECTION_DEFAULTS.riffMaxFreq;
  const selectedStrings =
    settings?.riffTuneStrings?.length ? settings.riffTuneStrings : DEFAULT_TUNE_STRINGS;
  const multi = settings?.riffTuneMulti ?? false;
  const referenceString = selectedStrings[0] ?? 1;
  const activeStrings = useMemo(
    () => (multi ? selectedStrings : [referenceString]),
    [multi, referenceString, selectedStrings],
  );
  const startFret = settings?.riffFretStart ?? 0;
  const endFret = settings?.riffFretEnd ?? 24;

  const activeDetection = hold ? heldDetection : detected;
  const micOn = micStatus === 'on';
  const level = clamp((levelDb + 60) / 55, 0, 1);
  const referenceMidi = OPEN_STRING_MIDI[referenceString] ?? 64;
  const positions = activeDetection
    ? activeStrings
        .map((string) => ({
          string,
          fret: fretForMidiOnString(string, activeDetection.midi),
        }))
        .filter((position) => position.fret >= startFret && position.fret <= endFret)
    : [];
  const anyPlayable = activeDetection
    ? activeStrings.some((string) => {
        const fret = fretForMidiOnString(string, activeDetection.midi);
        return fret >= 0 && fret <= 24;
      })
    : false;
  const cents = activeDetection?.cents ?? 0;
  const centsColor = !activeDetection
    ? colors.faint
    : Math.abs(cents) <= 5
      ? colors.green
      : Math.abs(cents) <= 15
        ? colors.gold
        : colors.rose;
  const stringColor = LANE_COLORS[referenceString] ?? colors.violet;
  const positionText = positions
    .map(
      (position) =>
        `${stringLabel(position.string)} ${
          position.fret === 0 ? 'open' : position.fret
        }`,
    )
    .join(' · ');

  const toggleString = (string: number) => {
    if (!multi) {
      updateSettings({ riffTuneStrings: [string] });
      return;
    }
    const exists = selectedStrings.includes(string);
    if (exists && selectedStrings.length === 1) return;
    const next = exists
      ? selectedStrings.filter((value) => value !== string)
      : [...selectedStrings, string].sort((a, b) => a - b);
    updateSettings({ riffTuneStrings: next });
  };

  const toggleHold = () => {
    if (hold) {
      setHold(false);
      setHeldDetection(null);
      return;
    }
    if (detected) {
      setHeldDetection(detected);
      setHold(true);
    }
  };

  const changeMinFreq = (delta: number) =>
    updateSettings({ riffMinFreq: clamp(minFreq + delta, 60, maxFreq - 50) });
  const changeMaxFreq = (delta: number) =>
    updateSettings({ riffMaxFreq: clamp(maxFreq + delta, minFreq + 50, 2000) });
  const changeStartFret = (delta: number) =>
    updateSettings({ riffFretStart: clamp(startFret + delta, 0, endFret - 1) });
  const changeEndFret = (delta: number) =>
    updateSettings({ riffFretEnd: clamp(endFret + delta, startFret + 1, 24) });

  return (
    <Screen bottomPadding={40}>
      <TopBar
        title="Tune mode"
        subtitle="Live detection · on-device"
        onBack={onBack}
        right={
          <Pill
            label={micOn ? 'LIVE' : 'MIC OFF'}
            color={micOn ? colors.green : colors.faint}
            background={micOn ? colors.greenSoft : 'rgba(255,255,255,0.04)'}
            border={micOn ? colors.greenBorder : colors.border}
          />
        }
      />

      <Card style={styles.tuneHero} accent={stringColor}>
        <View style={styles.tuneHeroRow}>
          <View style={styles.tuneNoteBlock}>
            <Text style={styles.tuneLabel}>{hold ? 'HELD NOTE' : 'DETECTED NOTE'}</Text>
            <Text
              style={[
                styles.tuneNoteName,
                { color: activeDetection ? stringColor : colors.faint },
              ]}
            >
              {activeDetection ? midiToNoteName(activeDetection.midi) : '—'}
            </Text>
            <Text style={styles.tuneNoteSub} numberOfLines={2}>
              {activeDetection
                ? positionText || 'Outside the shown fret range'
                : `Waiting on ${activeStrings.map(stringLabel).join(' / ')}`}
            </Text>
          </View>
          <View style={styles.tuneCentsBlock}>
            <Text style={[styles.tuneCentsValue, { color: centsColor }]}>
              {activeDetection ? `${cents > 0 ? '+' : ''}${Math.round(cents)}` : '—'}
            </Text>
            <Text style={styles.tuneCentsLabel}>CENTS</Text>
          </View>
        </View>

        <CentsMeter cents={activeDetection ? cents : null} color={centsColor} />

        <View style={styles.tuneMetaRow}>
          <TuneMeta
            label="FREQUENCY"
            value={activeDetection ? `${activeDetection.frequency.toFixed(1)} Hz` : '—'}
          />
          <TuneMeta
            label="CONFIDENCE"
            value={
              activeDetection ? `${Math.round(activeDetection.confidence * 100)}%` : '—'
            }
          />
          <TuneMeta label="LEVEL" value={micOn ? `${Math.round(level * 100)}%` : 'OFF'} />
        </View>

        <View style={styles.tuneHoldRow}>
          <Text style={styles.tuneHoldHint}>
            {hold ? 'Note frozen while you adjust.' : 'Freeze the detected note.'}
          </Text>
          <Pressable
            onPress={toggleHold}
            disabled={!detected && !hold}
            style={({ pressed }) => [
              styles.holdButton,
              hold && styles.holdButtonActive,
              !detected && !hold && styles.holdButtonDisabled,
              pressed && styles.pressed,
            ]}
            accessibilityLabel={hold ? 'Release held note' : 'Hold current note'}
          >
            <AppIcon
              name={hold ? 'play' : 'lock'}
              size={12}
              color={hold ? colors.gold : colors.muted}
            />
            <Text style={[styles.holdButtonText, hold && { color: colors.gold }]}>
              {hold ? 'Release' : 'Hold'}
            </Text>
          </Pressable>
        </View>
      </Card>

      {!micOn ? (
        <Card style={styles.card}>
          <View style={styles.tuneMicRow}>
            <AppIcon name="mic-off" size={15} color={colors.rose} />
            <Text style={styles.tuneMicText}>
              {micError ?? 'Microphone is not running. Enable it to see notes on the fretboard.'}
            </Text>
          </View>
          <GoldButton
            label={micStatus === 'starting' ? 'Starting…' : 'Enable microphone'}
            icon="mic"
            onPress={onToggleMic}
            disabled={micStatus === 'starting' || micStatus === 'unavailable'}
            style={{ marginTop: 10 }}
          />
        </Card>
      ) : null}

      <SectionHeader title="Fretboard" note={`${startFret}–${endFret}`} />
      <Card style={styles.card}>
        <View style={styles.tuneMultiRow}>
          <View style={styles.tuneMultiCopy}>
            <Text style={styles.tuneMultiLabel}>Multi-string dots</Text>
            <Text style={styles.tuneMultiHint}>
              {multi
                ? 'Show the note on every selected string.'
                : 'Show the note on one string at a time.'}
            </Text>
          </View>
          <Pressable
            onPress={() =>
              updateSettings({
                riffTuneMulti: !multi,
                riffTuneStrings: multi ? [referenceString] : selectedStrings,
              })
            }
            style={({ pressed }) => [styles.toggleButton, pressed && styles.pressed]}
            accessibilityLabel="Toggle multi-string dots"
          >
            <View style={[styles.toggleTrack, multi && styles.toggleTrackOn]}>
              <View style={[styles.toggleThumb, multi && styles.toggleThumbOn]} />
            </View>
          </Pressable>
        </View>

        <View style={styles.stringPicker}>
          {STRING_NUMBERS.map((string) => {
            const active = activeStrings.includes(string);
            const color = LANE_COLORS[string] ?? colors.violet;
            return (
              <Pressable
                key={string}
                onPress={() => toggleString(string)}
                style={({ pressed }) => [
                  styles.stringChip,
                  active && { borderColor: `${color}aa`, backgroundColor: `${color}18` },
                  pressed && styles.pressed,
                ]}
                accessibilityLabel={`Select ${stringLabel(string)} string`}
              >
                <Text style={[styles.stringChipLabel, active && { color }]}>
                  {STRING_LABELS[string]}
                </Text>
                <Text style={styles.stringChipNumber}>{string}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={styles.stringPickerHint}>
          {multi
            ? 'Toggle every string you are playing. Each selected string gets its own dot.'
            : 'Pick the string you are playing. The dot follows that string.'}
        </Text>

        <Fretboard
          startFret={startFret}
          endFret={endFret}
          selectedStrings={activeStrings}
          midi={activeDetection?.midi ?? null}
        />

        <View style={styles.tuneRangeNote}>
          <AppIcon
            name={!activeDetection ? 'info' : positions.length ? 'check-circle' : 'alert-triangle'}
            size={12}
            color={
              !activeDetection
                ? colors.faint
                : positions.length
                  ? colors.green
                  : colors.gold
            }
          />
          <Text
            numberOfLines={2}
            style={[
              styles.tuneRangeNoteText,
              {
                color: !activeDetection
                  ? colors.faint
                  : positions.length
                    ? colors.green
                    : colors.gold,
              },
            ]}
          >
            {!activeDetection
              ? 'Play a note to place it on the selected strings.'
              : positions.length
                ? `${positions.length} position${positions.length === 1 ? '' : 's'} in the shown range.`
                : anyPlayable
                  ? `${midiToNoteName(activeDetection.midi)} is outside fret ${startFret}–${endFret} on the selected strings.`
                  : `${midiToNoteName(activeDetection.midi)} cannot be played on the selected strings.`}
          </Text>
        </View>

        <View style={styles.tuneReferenceRow}>
          <Text style={styles.tuneReferenceHint}>
            Reference tone for the first selected open string ({midiToNoteName(referenceMidi)}).
          </Text>
          <OutlineButton
            compact
            label="Hear open string"
            icon="volume"
            onPress={() => RiffAudio.playTone(midiToFrequency(referenceMidi), 900)}
            disabled={micStatus === 'unavailable'}
          />
        </View>
      </Card>

      <SectionHeader title="Detection" note="Saved automatically" />
      <Card style={styles.card}>
        <TuneSlider
          label="Input sensitivity"
          hint={(next) =>
            `Noise gate ${Math.round(minRmsToDb(sensitivityToMinRms(next)))} dBFS. Raise for quiet picks, lower for room noise.`
          }
          value={sensitivity}
          min={0}
          max={100}
          step={1}
          color={colors.teal}
          format={(next) => `${Math.round(next)}%`}
          onChange={(next) => updateSettings({ riffSensitivity: Math.round(next) })}
        />

        <TuneSlider
          label="Minimum confidence"
          hint="How sure the detector must be before a note appears."
          value={minConfidence * 100}
          min={30}
          max={95}
          step={1}
          color={colors.gold}
          format={(next) => `${Math.round(next)}%`}
          onChange={(next) => updateSettings({ riffMinConfidence: Math.round(next) / 100 })}
        />

        <TuneSlider
          label="Pitch tolerance"
          hint="Allowed drift between frames before the note is rejected."
          value={pitchTolerance}
          min={20}
          max={100}
          step={5}
          color={colors.violet}
          format={(next) => `${Math.round(next)}¢`}
          onChange={(next) => updateSettings({ riffPitchTolerance: Math.round(next) })}
        />

        <View style={styles.tuneControl}>
          <View style={styles.tuneControlHead}>
            <View style={styles.tuneControlCopy}>
              <Text style={styles.tuneControlLabel}>Stable frames</Text>
              <Text style={styles.tuneControlHint}>
                Matching frames required before a note appears.
              </Text>
            </View>
            <Text style={[styles.tuneControlValue, { color: colors.teal }]}>
              {stabilityFrames}
            </Text>
          </View>
          <View style={styles.segmentRow}>
            {[2, 3, 4].map((frames) => {
              const active = frames === stabilityFrames;
              return (
                <Pressable
                  key={frames}
                  onPress={() => updateSettings({ riffStabilityFrames: frames })}
                  style={({ pressed }) => [
                    styles.segment,
                    active && styles.segmentActive,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                    {frames}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.tuneControl}>
          <View style={styles.tuneControlHead}>
            <View style={styles.tuneControlCopy}>
              <Text style={styles.tuneControlLabel}>Frequency range</Text>
              <Text style={styles.tuneControlHint}>
                Pitches outside this range are ignored. Defaults cover all six strings.
              </Text>
            </View>
            <Text style={[styles.tuneControlValue, { color: colors.gold }]}>
              {minFreq}–{maxFreq} Hz
            </Text>
          </View>
          <View style={styles.stepperRow}>
            <Text style={styles.stepperLabel}>Min</Text>
            <Stepper
              value={minFreq}
              unit=" Hz"
              onDecrease={() => changeMinFreq(-10)}
              onIncrease={() => changeMinFreq(10)}
            />
            <Text style={styles.stepperLabel}>Max</Text>
            <Stepper
              value={maxFreq}
              unit=" Hz"
              onDecrease={() => changeMaxFreq(-50)}
              onIncrease={() => changeMaxFreq(50)}
            />
          </View>
        </View>

        <View style={styles.tuneControl}>
          <View style={styles.tuneControlHead}>
            <View style={styles.tuneControlCopy}>
              <Text style={styles.tuneControlLabel}>Fret range</Text>
              <Text style={styles.tuneControlHint}>The section of the neck shown above.</Text>
            </View>
            <Text style={[styles.tuneControlValue, { color: colors.violet }]}>
              {startFret}–{endFret}
            </Text>
          </View>
          <View style={styles.presetRow}>
            {[
              { label: '0–12', start: 0, end: 12 },
              { label: '0–15', start: 0, end: 15 },
              { label: '0–24', start: 0, end: 24 },
            ].map((preset) => {
              const active = startFret === preset.start && endFret === preset.end;
              return (
                <Pressable
                  key={preset.label}
                  onPress={() =>
                    updateSettings({ riffFretStart: preset.start, riffFretEnd: preset.end })
                  }
                  style={({ pressed }) => [
                    styles.presetChip,
                    active && styles.presetChipActive,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.presetChipText, active && styles.presetChipTextActive]}>
                    {preset.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.stepperRow}>
            <Text style={styles.stepperLabel}>Start</Text>
            <Stepper
              value={startFret}
              onDecrease={() => changeStartFret(-1)}
              onIncrease={() => changeStartFret(1)}
            />
            <Text style={styles.stepperLabel}>End</Text>
            <Stepper
              value={endFret}
              onDecrease={() => changeEndFret(-1)}
              onIncrease={() => changeEndFret(1)}
            />
          </View>
        </View>

        <OutlineButton
          label="Reset detection"
          icon="rotate-ccw"
          onPress={() => updateSettings({ ...DETECTION_DEFAULTS })}
          style={{ marginTop: 12 }}
        />
      </Card>

      <View style={styles.footerNote}>
        <AppIcon name="info" size={12} color={colors.faint} />
        <Text style={styles.footerText}>
          Detection settings are stored on this device and apply to Learn and Perform mode too.
          The microphone is never recorded or uploaded.
        </Text>
      </View>
    </Screen>
  );
}

const Fretboard = React.memo(function Fretboard({
  startFret,
  endFret,
  selectedStrings,
  midi,
}: {
  startFret: number;
  endFret: number;
  selectedStrings: number[];
  midi: number | null;
}) {
  const frets = useMemo(
    () => Array.from({ length: endFret - startFret + 1 }, (_, index) => startFret + index),
    [endFret, startFret],
  );

  return (
    <View style={styles.fretboard}>
      <View>
        {STRING_NUMBERS.map((string) => {
          const selected = selectedStrings.includes(string);
          const color = LANE_COLORS[string] ?? colors.violet;
          const fret = midi === null ? null : fretForMidiOnString(string, midi);
          const inRange = fret !== null && fret >= startFret && fret <= endFret;

          return (
            <View
              key={string}
              style={[styles.fretStringRow, selected && styles.fretStringRowActive]}
            >
              <View style={styles.fretStringLabelCell}>
                <Text style={[styles.fretStringLabel, selected && { color }]}>
                  {STRING_LABELS[string]}
                </Text>
              </View>
              {frets.map((fretNumber) => (
                <View
                  key={fretNumber}
                  style={[styles.fretCell, fretNumber === 0 && styles.fretCellNut]}
                >
                  {INLAY_FRETS.has(fretNumber) ? (
                    fretNumber === 12 || fretNumber === 24 ? (
                      <View style={styles.fretInlayPair}>
                        <View style={styles.fretInlay} />
                        <View style={styles.fretInlay} />
                      </View>
                    ) : (
                      <View style={styles.fretInlay} />
                    )
                  ) : null}
                  {selected && inRange && fret === fretNumber ? (
                    <View style={[styles.fretDot, { backgroundColor: color, borderColor: colors.white }]}>
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.5}
                        style={styles.fretDotText}
                      >
                        {midi !== null ? midiToNoteName(midi) : ''}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ))}
            </View>
          );
        })}
      </View>
      <View style={styles.fretNumberRow}>
        <View style={styles.fretStringLabelCell} />
        {frets.map((fretNumber) => (
          <View key={fretNumber} style={styles.fretNumberCell}>
            <Text style={styles.fretNumber}>{fretNumber}</Text>
          </View>
        ))}
      </View>
    </View>
  );
});

function CentsMeter({ cents, color }: { cents: number | null; color: string }) {
  const active = cents === null ? -1 : Math.round((clamp(cents, -50, 50) + 50) / 5);
  return (
    <View style={styles.centsMeterWrap}>
      <View style={styles.centsMeter}>
        {Array.from({ length: 21 }).map((_, index) => (
          <View
            key={index}
            style={[
              styles.centsTick,
              index === 10 && styles.centsTickCenter,
              index === active && { backgroundColor: color, height: 13 },
            ]}
          />
        ))}
      </View>
      <View style={styles.centsScale}>
        <Text style={styles.centsScaleText}>-50</Text>
        <Text style={styles.centsScaleText}>0</Text>
        <Text style={styles.centsScaleText}>+50</Text>
      </View>
    </View>
  );
}

function TuneMeta({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.tuneMeta}>
      <Text style={styles.tuneMetaLabel}>{label}</Text>
      <Text style={styles.tuneMetaValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function TuneSlider({
  label,
  hint,
  value,
  min,
  max,
  step,
  color,
  format,
  onChange,
}: {
  label: string;
  hint: string | ((value: number) => string);
  value: number;
  min: number;
  max: number;
  step: number;
  color: string;
  format: (value: number) => string;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);

  return (
    <View style={styles.tuneControl}>
      <View style={styles.tuneControlHead}>
        <View style={styles.tuneControlCopy}>
          <Text style={styles.tuneControlLabel}>{label}</Text>
          <Text style={styles.tuneControlHint}>
            {typeof hint === 'function' ? hint(draft) : hint}
          </Text>
        </View>
        <Text style={[styles.tuneControlValue, { color }]}>{format(draft)}</Text>
      </View>
      <Slider
        style={styles.slider}
        minimumValue={min}
        maximumValue={max}
        step={step}
        value={draft}
        onValueChange={setDraft}
        onSlidingComplete={onChange}
        minimumTrackTintColor={color}
        maximumTrackTintColor="rgba(255,255,255,0.1)"
        thumbTintColor={color}
      />
    </View>
  );
}

function Stepper({
  value,
  unit = '',
  onDecrease,
  onIncrease,
}: {
  value: number;
  unit?: string;
  onDecrease: () => void;
  onIncrease: () => void;
}) {
  return (
    <View style={styles.stepper}>
      <Pressable
        onPress={onDecrease}
        style={({ pressed }) => [styles.stepperButton, pressed && styles.pressed]}
        accessibilityLabel="Decrease"
      >
        <AppIcon name="minus" size={12} color={colors.text} />
      </Pressable>
      <Text style={styles.stepperValue}>
        {value}
        {unit}
      </Text>
      <Pressable
        onPress={onIncrease}
        style={({ pressed }) => [styles.stepperButton, pressed && styles.pressed]}
        accessibilityLabel="Increase"
      >
        <AppIcon name="plus" size={12} color={colors.text} />
      </Pressable>
    </View>
  );
}

const RecordedNotesList = React.memo(function RecordedNotesList({
  notes,
  onDelete,
}: {
  notes: RecordedRiffNote[];
  onDelete: (index: number) => void;
}) {
  if (!notes.length) {
    return (
      <View style={styles.recordEmpty}>
        <AppIcon name="mic" size={18} color={colors.faint} />
        <Text style={styles.recordEmptyText}>
          No notes yet. Play a single note and it will appear here with its string and fret.
        </Text>
      </View>
    );
  }

  return (
    <>
      {notes.map((note, index) => (
        <View
          key={`${index}-${note.midi}`}
          style={[
            styles.recordNoteRow,
            index === notes.length - 1 && styles.takeRowLast,
          ]}
        >
          <View style={styles.recordNoteIndex}>
            <Text style={styles.recordNoteIndexText}>{index + 1}</Text>
          </View>
          <View style={styles.recordNoteCopy}>
            <Text style={styles.recordNoteName}>{midiToNoteName(note.midi)}</Text>
            <Text style={styles.recordNoteMeta}>
              {stringLabel(note.string)} ·{' '}
              {note.fret === 0 ? 'open' : `fret ${note.fret}`} · beat {index + 1}
            </Text>
          </View>
          <Pressable
            onPress={() => onDelete(index)}
            hitSlop={8}
            style={({ pressed }) => [
              styles.recordNoteDelete,
              pressed && styles.pressed,
            ]}
            accessibilityLabel={`Delete note ${index + 1}`}
          >
            <AppIcon name="x" size={13} color={colors.rose} />
          </Pressable>
        </View>
      ))}
    </>
  );
});

function RiffRecorderView({
  notes,
  detected,
  micStatus,
  micError,
  paused,
  title,
  tempo,
  onTitleChange,
  onTempoChange,
  onUndo,
  onClear,
  onDelete,
  onTogglePause,
  onSave,
  onBack,
  onEnableMic,
}: {
  notes: RecordedRiffNote[];
  detected: TuneDetection | null;
  micStatus: MicStatus;
  micError: string | null;
  paused: boolean;
  title: string;
  tempo: number;
  onTitleChange: (value: string) => void;
  onTempoChange: (value: number) => void;
  onUndo: () => void;
  onClear: () => void;
  onDelete: (index: number) => void;
  onTogglePause: () => void;
  onSave: () => void;
  onBack: () => void;
  onEnableMic: () => void;
}) {
  const micOn = micStatus === 'on';
  const canSave = notes.length > 0;

  return (
    <Screen bottomPadding={40}>
      <TopBar
        title="Record a riff"
        subtitle="Play one note at a time"
        onBack={onBack}
        right={
          <Pill
            label={paused ? 'PAUSED' : micOn ? 'RECORDING' : 'MIC OFF'}
            color={paused ? colors.gold : micOn ? colors.rose : colors.faint}
            background={
              paused
                ? colors.goldSoft
                : micOn
                  ? colors.roseSoft
                  : 'rgba(255,255,255,0.04)'
            }
            border={paused ? colors.goldBorder : micOn ? colors.roseBorder : colors.border}
          />
        }
      />

      <Card style={styles.recordHero} accent={colors.teal}>
        <View style={styles.recordHeroRow}>
          <View style={styles.recordHeroCopy}>
            <Text style={styles.recordLabel}>LIVE NOTE</Text>
            <Text
              style={[styles.recordDetected, { color: detected ? colors.teal : colors.faint }]}
            >
              {detected ? midiToNoteName(detected.midi) : '—'}
            </Text>
            <Text style={styles.recordHint}>
              {paused
                ? 'Paused. Resume when you are ready for the next note.'
                : notes.length
                  ? 'Play the next note. It is added on the next beat.'
                  : 'Play the first note to start the riff.'}
            </Text>
          </View>
          <View style={styles.recordCount}>
            <Text style={styles.recordCountValue}>{notes.length}</Text>
            <Text style={styles.recordCountLabel}>NOTES</Text>
          </View>
        </View>
        <View style={styles.recordActions}>
          <OutlineButton
            compact
            label={paused ? 'Resume' : 'Pause'}
            icon={paused ? 'play' : 'pause'}
            onPress={onTogglePause}
          />
          <OutlineButton
            compact
            label="Undo"
            icon="rotate-ccw"
            onPress={onUndo}
            disabled={!notes.length}
          />
          <OutlineButton
            compact
            label="Clear"
            icon="trash"
            onPress={onClear}
            disabled={!notes.length}
            danger
          />
        </View>
      </Card>

      {!micOn ? (
        <Card style={styles.card}>
          <View style={styles.tuneMicRow}>
            <AppIcon name="mic-off" size={15} color={colors.rose} />
            <Text style={styles.tuneMicText}>
              {micError ?? 'Microphone is not running. Enable it to record notes.'}
            </Text>
          </View>
          <GoldButton
            label={micStatus === 'starting' ? 'Starting…' : 'Enable microphone'}
            icon="mic"
            onPress={onEnableMic}
            disabled={micStatus === 'starting' || micStatus === 'unavailable'}
            style={{ marginTop: 10 }}
          />
        </Card>
      ) : null}

      <SectionHeader title="Captured notes" note={`${notes.length} total`} />
      <Card style={styles.card}>
        <RecordedNotesList notes={notes} onDelete={onDelete} />
      </Card>

      <SectionHeader title="Riff details" note={`${tempo} BPM`} />
      <Card style={styles.card}>
        <Text style={styles.recordFieldLabel}>NAME</Text>
        <TextInput
          value={title}
          onChangeText={onTitleChange}
          placeholder="My riff"
          placeholderTextColor={colors.faint}
          style={styles.recordInput}
          maxLength={60}
        />
        <View style={styles.recordTempoRow}>
          <View style={styles.recordTempoCopy}>
            <Text style={styles.recordFieldLabel}>TEMPO</Text>
            <Text style={styles.recordTempoHint}>One note per beat at this tempo.</Text>
          </View>
          <Stepper
            value={tempo}
            unit=" BPM"
            onDecrease={() => onTempoChange(clamp(tempo - 5, 60, 180))}
            onIncrease={() => onTempoChange(clamp(tempo + 5, 60, 180))}
          />
        </View>
      </Card>

      <GoldButton
        label="Save riff to library"
        icon="check-circle"
        onPress={onSave}
        disabled={!canSave}
        style={{ marginTop: 12 }}
      />
      <Text style={styles.recordSaveHint}>
        The riff uses standard tuning and places each note at its lowest available fret.
      </Text>
      <View style={styles.footerNote}>
        <AppIcon name="info" size={12} color={colors.faint} />
        <Text style={styles.footerText}>
          Notes are added from the live mic one at a time. Pause recording while you tune or
          reposition your hands.
        </Text>
      </View>
    </Screen>
  );
}

function GameView({
  chart,
  lanes,
  mode,
  phase,
  engine,
  tempo,
  calibration,
  track,
  onTrackLayout,
  judgement,
  detected,
  levelDb,
  micStatus,
  micError,
  learnIndex,
  resultCount,
  wrongMidi,
  hitFlash,
  onQuit,
  onSkip,
  onHear,
}: {
  chart: RiffChart;
  lanes: number[];
  mode: RiffMode;
  phase: Phase;
  engine: RiffEngine;
  tempo: number;
  calibration: number;
  track: { width: number; height: number };
  onTrackLayout: (event: LayoutChangeEvent) => void;
  judgement: { grade: RiffNoteGrade; timingMs?: number; key: number } | null;
  detected: { midi: number; confidence: number } | null;
  levelDb: number;
  micStatus: MicStatus;
  micError: string | null;
  learnIndex: number;
  resultCount: number;
  wrongMidi: number | null;
  hitFlash: { index: number; key: number } | null;
  onQuit: () => void;
  onSkip: () => void;
  onHear: () => void;
}) {
  const insets = useSafeAreaInsets();
  const now = Date.now();
  const total = chart.notes.length;
  const beatMs = 60000 / Math.max(1, tempo);
  const trackHeight = track.height || 420;
  const laneWidth = track.width > 0 ? track.width / lanes.length : 0;
  const hitLine = trackHeight * 0.76;
  const beatPx = Math.max(44, (hitLine - 18) / FALL_BEATS);
  const tileHeight = Math.max(26, beatPx - 6);
  const currentBeat =
    engine.startTime > 0 ? (now - engine.startTime) / beatMs : 0;
  const currentNote = chart.notes[learnIndex];
  const remainingCountIn = Math.max(
    1,
    Math.ceil((engine.startTime - now) / beatMs),
  );
  const hits = Object.values(engine.results).filter((result) => result.pitchCorrect).length;
  const level = clamp((levelDb + 60) / 55, 0, 1);

  const hitAnim = useRef(new Animated.Value(0)).current;
  const flashNote = hitFlash ? chart.notes[hitFlash.index] : undefined;
  const flashLane = flashNote ? lanes.indexOf(flashNote.string) : -1;

  useEffect(() => {
    if (!hitFlash) return;
    hitAnim.setValue(0);
    Animated.timing(hitAnim, {
      toValue: 1,
      duration: 300,
      useNativeDriver: true,
    }).start();
  }, [hitAnim, hitFlash]);

  const hitScale = hitAnim.interpolate({
    inputRange: [0, 0.35, 1],
    outputRange: [1.12, 1.04, 1],
  });
  const hitOpacity = hitAnim.interpolate({
    inputRange: [0, 0.55, 1],
    outputRange: [1, 0.9, 0],
  });

  return (
    <View style={styles.gameRoot}>
      <Backdrop />
      <View
        style={[
          styles.gameContent,
          { paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 12) },
        ]}
      >
        <View style={styles.gameHeader}>
          <Pressable
            onPress={onQuit}
            style={({ pressed }) => [styles.gameQuit, pressed && styles.pressed]}
            accessibilityLabel="Leave the run"
          >
            <AppIcon name="x" size={17} color={colors.text} />
          </Pressable>
          <View style={styles.gameTitles}>
            <Text style={styles.gameTitle}>{chart.title}</Text>
            <Text style={styles.gameSub}>
              {mode === 'perform' ? 'PERFORM' : 'LEARN'} · {tempo} BPM
            </Text>
          </View>
          <View style={styles.gameScore}>
            <Text style={styles.gameScoreValue}>
              {resultCount}
              <Text style={styles.gameScoreTotal}>/{total}</Text>
            </Text>
            <Text style={styles.gameScoreLabel}>{`${hits} HITS`}</Text>
          </View>
        </View>

        <View style={styles.gameProgress}>
          <ProgressBar
            progress={total > 0 ? resultCount / total : 0}
            color={mode === 'perform' ? colors.gold : colors.teal}
            height={3}
          />
        </View>

        {mode === 'learn' && currentNote ? (
          <View style={styles.learnBar}>
            <View style={styles.learnPrompt}>
              <Text style={styles.learnPromptLabel}>PLAY</Text>
              <Text style={styles.learnPromptNote}>{midiToNoteName(currentNote.midi)}</Text>
              <Text style={styles.learnPromptSub}>
                {stringLabel(currentNote.string)} string · fret {slideLabel(currentNote)}
              </Text>
              {wrongMidi !== null ? (
                <Text style={styles.learnWrong}>heard {midiToNoteName(wrongMidi)}</Text>
              ) : null}
            </View>
            <View style={styles.learnActions}>
              <Pressable
                onPress={onHear}
                style={({ pressed }) => [styles.smallButton, pressed && styles.pressed]}
              >
                <AppIcon name="volume" size={13} color={colors.teal} />
                <Text style={styles.smallButtonText}>Hear</Text>
              </Pressable>
              <Pressable
                onPress={onSkip}
                style={({ pressed }) => [styles.smallButton, pressed && styles.pressed]}
              >
                <AppIcon name="chevronRight" size={13} color={colors.muted} />
                <Text style={[styles.smallButtonText, { color: colors.muted }]}>Skip</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={styles.performBar}>
            <View style={styles.performHeard}>
              <AppIcon name="mic" size={13} color={micStatus === 'on' ? colors.teal : colors.faint} />
              <Text style={styles.performHeardLabel}>HEARD</Text>
              <Text style={[styles.performHeardNote, wrongMidi ? { color: colors.rose } : null]}>
                {detected ? midiToNoteName(detected.midi) : '—'}
              </Text>
            </View>
            <View style={styles.performMeter}>
              {Array.from({ length: 12 }).map((_, index) => (
                <View
                  key={index}
                  style={[
                    styles.performMeterBar,
                    index / 12 < level && {
                      backgroundColor: index > 9 ? colors.rose : colors.teal,
                    },
                  ]}
                />
              ))}
            </View>
          </View>
        )}

        <View style={styles.laneHeader}>
          {lanes.map((string) => (
            <View key={string} style={styles.laneHeaderCell}>
              <Text style={[styles.laneHeaderText, { color: `${LANE_COLORS[string] ?? colors.gold}cc` }]}>
                {STRING_LABELS[string] ?? string}
              </Text>
            </View>
          ))}
        </View>

        <View style={styles.track} onLayout={onTrackLayout}>
          <View style={styles.lanes} pointerEvents="none">
            {lanes.map((string, index) => (
              <View
                key={string}
                style={[
                  styles.lane,
                  {
                    backgroundColor:
                      index % 2 === 0 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.12)',
                  },
                ]}
              />
            ))}
          </View>

          <LinearGradient
            pointerEvents="none"
            colors={['rgba(5,7,10,0.96)', 'rgba(5,7,10,0)']}
            style={styles.trackFadeTop}
          />

          {laneWidth > 0 &&
            chart.notes.map((note, index) => {
              if (hitFlash?.index === index) return null;
              if (engine.results[index]) return null;
              if (note.startBeat < currentBeat - 0.7) return null;
              if (note.startBeat > currentBeat + FALL_BEATS + 0.4) return null;
              const lane = lanes.indexOf(note.string);
              if (lane < 0) return null;
              const y = hitLine - tileHeight - (note.startBeat - currentBeat) * beatPx;
              if (y < -tileHeight || y > trackHeight + 20) return null;
              const color = LANE_COLORS[note.string] ?? colors.gold;
              const isCurrent = mode === 'learn' && index === learnIndex;
              return (
                <View
                  key={`${index}-${note.startBeat}`}
                  style={[
                    styles.tile,
                    {
                      left: lane * laneWidth + 5,
                      width: Math.max(20, laneWidth - 10),
                      top: y,
                      height: tileHeight,
                      borderColor: isCurrent ? colors.white : `${color}dd`,
                      backgroundColor: isCurrent ? `${color}66` : `${color}38`,
                    },
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.55}
                    style={[styles.tileFret, { color: isCurrent ? colors.white : color }]}
                  >
                    {slideLabel(note)}
                  </Text>
                  <Text style={styles.tileNote}>{midiToNoteName(note.midi)}</Text>
                  {note.technique === 'slide' ? (
                    <Text style={styles.tileTechnique}>SLIDE</Text>
                  ) : note.technique === 'legato' ? (
                    <Text style={styles.tileTechnique}>LEGATO</Text>
                  ) : null}
                </View>
              );
            })}

          {laneWidth > 0 && hitFlash && flashNote && flashLane >= 0 ? (
            <Animated.View
              key={`hit-${hitFlash.key}`}
              pointerEvents="none"
              style={[
                styles.tile,
                styles.tileHit,
                {
                  left: flashLane * laneWidth + 5,
                  width: Math.max(20, laneWidth - 10),
                  top: hitLine - tileHeight,
                  height: tileHeight,
                  opacity: hitOpacity,
                  transform: [{ scale: hitScale }],
                },
              ]}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.55}
                style={[styles.tileFret, styles.tileHitFret]}
              >
                {slideLabel(flashNote)}
              </Text>
              <Text style={styles.tileHitNote}>{midiToNoteName(flashNote.midi)}</Text>
              {flashNote.technique === 'slide' ? (
                <Text style={styles.tileHitTechnique}>SLIDE</Text>
              ) : flashNote.technique === 'legato' ? (
                <Text style={styles.tileHitTechnique}>LEGATO</Text>
              ) : null}
            </Animated.View>
          ) : null}

          <View style={[styles.hitLine, { top: hitLine }]} pointerEvents="none">
            <View style={styles.hitLineGlow} />
            {lanes.map((string) => (
              <View key={string} style={styles.hitMarkerWrap}>
                <View
                  style={[
                    styles.hitMarker,
                    {
                      borderColor: `${LANE_COLORS[string] ?? colors.gold}aa`,
                      backgroundColor: `${LANE_COLORS[string] ?? colors.gold}18`,
                    },
                  ]}
                />
              </View>
            ))}
          </View>

          <LinearGradient
            pointerEvents="none"
            colors={['rgba(5,7,10,0)', 'rgba(5,7,10,0.9)']}
            style={styles.trackFadeBottom}
          />

          {judgement ? (
            <Text
              key={judgement.key}
              style={[
                styles.judgement,
                { top: hitLine - 58, color: GRADE_COLOR[judgement.grade] },
              ]}
            >
              {GRADE_LABEL[judgement.grade]}
              {judgement.timingMs !== undefined && judgement.grade !== 'wrong'
                ? `  ${formatTimingMs(judgement.timingMs)}`
                : ''}
            </Text>
          ) : null}

          {phase === 'countin' ? (
            <View style={styles.countOverlay} pointerEvents="none">
              <Text style={styles.countNumber}>{remainingCountIn}</Text>
              <Text style={styles.countLabel}>GET READY</Text>
              <Text style={styles.countHint}>First note lands on beat one</Text>
            </View>
          ) : null}

          {micStatus !== 'on' && phase === 'playing' ? (
            <View style={styles.micWarning} pointerEvents="none">
              <AppIcon name="mic-off" size={12} color={colors.rose} />
              <Text style={styles.micWarningText}>
                {micError ?? 'Microphone is not running'}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.gameFooter}>
          <Text style={styles.gameFooterText}>
            {mode === 'perform'
              ? `Input calibration ${calibration} ms · pitch 65% / timing 35%`
              : `Late, wrong, and missed notes are tracked · ${tempo} BPM`}
          </Text>
          <View style={styles.gameFooterDot} />
          <Text style={styles.gameFooterText}>
            {mode === 'learn' ? `${hits}/${total} matched` : `${hits} clean`}
          </Text>
        </View>
      </View>
    </View>
  );
}

function ResultsView({
  chart,
  summary,
  saved,
  mode,
  tempo,
  noteResults,
  onBack,
  onReplay,
  onReview,
}: {
  chart: RiffChart;
  summary: RiffSummary;
  saved: SavedTake | null;
  mode: RiffMode;
  tempo: number;
  noteResults: Array<RiffNoteResult | undefined>;
  onBack: () => void;
  onReplay: () => void;
  onReview: () => void;
}) {
  const score = Math.round(summary.score);
  const color = scoreColor(score);
  const problems = noteResults
    .map((result, index) => ({ result, index }))
    .filter((entry): entry is { result: RiffNoteResult; index: number } => Boolean(entry.result))
    .filter((entry) => entry.result.grade !== 'perfect' || !entry.result.pitchCorrect)
    .slice(0, 8);
  const perfect = noteResults.filter((result) => result?.grade === 'perfect').length;
  const good = noteResults.filter((result) => result?.grade === 'good').length;
  const late = noteResults.filter((result) => result?.grade === 'late').length;
  const wrong = noteResults.filter((result) => result?.grade === 'wrong').length;
  const missed = noteResults.filter((result) => result?.grade === 'miss').length;

  return (
    <Screen bottomPadding={36}>
      <TopBar
        title="Run complete"
        subtitle={`${chart.title} · ${tempo} BPM`}
        onBack={onBack}
        right={
          <Pill
            label={mode === 'perform' ? 'PERFORM' : 'LEARN'}
            color={mode === 'perform' ? colors.gold : colors.teal}
            background={mode === 'perform' ? colors.goldSoft : colors.tealSoft}
            border={mode === 'perform' ? colors.goldBorder : colors.tealBorder}
          />
        }
      />

      <Card style={styles.resultHero} accent={color}>
        <ProgressRing progress={score / 100} size={156} strokeWidth={8} color={color}>
          <Text style={[styles.resultScore, { color }]}>{score}</Text>
          <Text style={styles.resultScoreLabel}>SCORE</Text>
        </ProgressRing>
        <Text style={styles.resultTitle}>{scoreLabel(score)}</Text>
        <Text style={styles.resultSub}>
          {summary.notesHit} of {summary.notesTotal} pitches matched · best streak {summary.streak}
        </Text>
        <View style={styles.resultChips}>
          <Pill label={`${perfect} PERFECT`} color={colors.gold2} background={colors.goldSoft} border={colors.goldBorder} />
          <Pill label={`${good} GOOD`} color={colors.teal} background={colors.tealSoft} border={colors.tealBorder} />
          <Pill label={`${late} LATE`} color={colors.gold} background={colors.goldSoft} border={colors.goldBorder} />
          <Pill label={`${wrong} WRONG`} color={colors.rose} background={colors.roseSoft} border={colors.roseBorder} />
          <Pill label={`${missed} MISSED`} color={colors.rose} background={colors.roseSoft} border={colors.roseBorder} />
        </View>
      </Card>

      <View style={styles.resultStats}>
        <ResultStat label="PITCH" value={`${Math.round(summary.pitchAccuracy)}%`} color={colors.teal} />
        <ResultStat
          label="TIMING"
          value={`${Math.round(summary.timingAccuracy)}%`}
          color={colors.gold}
        />
        <ResultStat label="STREAK" value={`${summary.streak}`} color={colors.violet} />
      </View>

      <Card style={styles.xpCard}>
        <View style={styles.xpRow}>
          <IconBubble
            icon="zap"
            size={38}
            iconSize={17}
            color={colors.gold}
            background={colors.goldSoft}
            border={colors.goldBorder}
          />
          <View style={styles.xpCopy}>
            <Text style={styles.xpTitle}>
              {saved && saved.xp > 0
                ? `+${saved.xp} XP to Guitar`
                : 'Daily XP already claimed'}
            </Text>
            <Text style={styles.xpBody}>
              {saved && saved.xp > 0
                ? saved.levelsGained > 0
                  ? 'Level up! The take is saved in your journal.'
                  : 'Saved to your journal and counted as Guitar practice.'
                : 'The take still counts in your journal. Come back tomorrow for more practice XP.'}
            </Text>
          </View>
        </View>
        <View style={styles.xpMetaRow}>
          <Text style={styles.xpMeta}>
            Calibration {saved?.take.calibrationMs ?? 80} ms · {tempo} BPM
          </Text>
          <Text style={styles.xpMeta}>
            {Math.round((saved?.take.durationMs ?? 0) / 1000)}s take
          </Text>
        </View>
      </Card>

      {problems.length ? (
        <>
          <SectionHeader title="What to clean up" note={`${problems.length} shown`} />
          <Card style={styles.card}>
            {problems.map((entry, index) => {
              const result = entry.result;
              const note = chart.notes[entry.index];
              return (
                <View
                  key={entry.index}
                  style={[styles.problemRow, index === problems.length - 1 && styles.takeRowLast]}
                >
                  <View style={styles.problemNote}>
                    <Text style={styles.problemNoteName}>{midiToNoteName(result.expectedMidi)}</Text>
                    <Text style={styles.problemNoteMeta}>
                      {stringLabel(note.string)} · fret {slideLabel(note)}
                    </Text>
                  </View>
                  <Text style={styles.problemHeard}>
                    {result.detectedMidi !== undefined
                      ? `heard ${midiToNoteName(result.detectedMidi)}`
                      : 'not heard'}
                  </Text>
                  <Pill
                    label={GRADE_LABEL[result.grade]}
                    color={GRADE_COLOR[result.grade]}
                    background={`${GRADE_COLOR[result.grade]}18`}
                    border={`${GRADE_COLOR[result.grade]}44`}
                  />
                </View>
              );
            })}
          </Card>
        </>
      ) : (
        <View style={styles.cleanCard}>
          <AppIcon name="sparkles" size={18} color={colors.teal} />
          <Text style={styles.cleanText}>No misses. Every note landed. Run it again faster.</Text>
        </View>
      )}

      <View style={styles.resultActions}>
        <GoldButton label="Play again" icon="rotate-ccw" onPress={onReplay} style={{ flex: 1 }} />
        <OutlineButton label="Trainer" icon="sliders" onPress={onReview} style={{ flex: 1 }} />
      </View>
      <OutlineButton label="Back to Guitar" icon="back" onPress={onBack} style={{ marginTop: 10 }} />
    </Screen>
  );
}

function ResultStat({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <View style={styles.resultStat}>
      <Text style={styles.resultStatLabel}>{label}</Text>
      <Text style={[styles.resultStatValue, { color }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.tealBorder,
    padding: 15,
    overflow: 'hidden',
  },
  heroGlow: {
    position: 'absolute',
    width: 160,
    height: 160,
    right: -70,
    top: -90,
    borderRadius: 80,
    backgroundColor: colors.teal,
    opacity: 0.12,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 11,
  },
  heroInfo: {
    flex: 1,
    minWidth: 0,
  },
  heroTitle: {
    fontFamily: fonts.displayBold,
    fontSize: 23,
    letterSpacing: -0.6,
    color: colors.text,
  },
  heroArtist: {
    fontFamily: fonts.medium,
    fontSize: 10,
    color: colors.teal,
    marginTop: 2,
  },
  heroSource: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    color: colors.faint,
    marginTop: 3,
  },
  heroChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 13,
  },
  heroBody: {
    fontFamily: fonts.regular,
    fontSize: 10,
    lineHeight: 15.5,
    color: colors.muted,
    marginTop: 12,
  },
  bestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 11,
  },
  bestText: {
    fontFamily: fonts.semibold,
    fontSize: 9,
    color: colors.gold,
  },
  card: {
    padding: 14,
  },
  micHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  micDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.faint,
  },
  micDotOn: {
    backgroundColor: colors.green,
  },
  micTitle: {
    flex: 1,
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.text,
  },
  meterRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 3,
    height: 34,
    marginTop: 14,
  },
  meterBar: {
    flex: 1,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  detectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.07)',
  },
  detectBlock: {
    flex: 1,
  },
  detectDivider: {
    width: StyleSheet.hairlineWidth,
    height: 26,
    backgroundColor: 'rgba(255,255,255,0.08)',
    marginHorizontal: 10,
  },
  detectLabel: {
    fontFamily: fonts.semibold,
    fontSize: 7,
    letterSpacing: 1.1,
    color: colors.faint,
  },
  detectNote: {
    fontFamily: fonts.displayBold,
    fontSize: 22,
    letterSpacing: -0.4,
    marginTop: 1,
  },
  detectString: {
    fontFamily: fonts.medium,
    fontSize: 11,
    color: colors.text,
    marginTop: 4,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    marginTop: 12,
    padding: 9,
    borderRadius: 9,
    backgroundColor: colors.roseSoft,
    borderWidth: 1,
    borderColor: colors.roseBorder,
  },
  errorText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 13.5,
    color: colors.rose,
  },
  micActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 13,
  },
  micHint: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    lineHeight: 13,
    color: colors.faint,
    marginTop: 10,
  },
  calibrationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 24,
    paddingVertical: 4,
  },
  stepButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: 'rgba(255,255,255,0.035)',
  },
  calibrationValue: {
    alignItems: 'center',
    minWidth: 100,
  },
  calibrationNumber: {
    fontFamily: fonts.displayBold,
    fontSize: 32,
    lineHeight: 34,
    color: colors.gold2,
    letterSpacing: -0.8,
  },
  calibrationUnit: {
    fontFamily: fonts.medium,
    fontSize: 8,
    letterSpacing: 0.5,
    color: colors.faint,
    marginTop: 1,
  },
  calibrationHint: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    lineHeight: 13,
    color: colors.muted,
    marginTop: 12,
    textAlign: 'center',
  },
  modeCard: {
    padding: 14,
    marginBottom: 10,
  },
  modeHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 12,
  },
  modeCopy: {
    flex: 1,
    minWidth: 0,
  },
  modeTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  modeTitle: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.text,
  },
  modeBody: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 14,
    color: colors.muted,
    marginTop: 5,
  },
  libraryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.07)',
  },
  libraryIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.035)',
  },
  libraryCopy: {
    flex: 1,
    minWidth: 0,
  },
  libraryTitle: {
    fontFamily: fonts.semibold,
    fontSize: 10.5,
    color: colors.text,
  },
  libraryMeta: {
    fontFamily: fonts.regular,
    fontSize: 8,
    color: colors.faint,
    marginTop: 2,
  },
  libraryDelete: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.roseBorder,
    backgroundColor: colors.roseSoft,
  },
  tuneMultiRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingBottom: 10,
    marginBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.07)',
  },
  tuneMultiCopy: {
    flex: 1,
    minWidth: 0,
  },
  tuneMultiLabel: {
    fontFamily: fonts.semibold,
    fontSize: 10.5,
    color: colors.text,
  },
  tuneMultiHint: {
    fontFamily: fonts.regular,
    fontSize: 8,
    lineHeight: 12,
    color: colors.faint,
    marginTop: 2,
  },
  toggleButton: {
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  toggleTrack: {
    width: 42,
    height: 24,
    borderRadius: 12,
    padding: 3,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  toggleTrackOn: {
    borderColor: colors.tealBorder,
    backgroundColor: colors.tealSoft,
  },
  toggleThumb: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.muted,
  },
  toggleThumbOn: {
    backgroundColor: colors.teal,
    transform: [{ translateX: 18 }],
  },
  tuneHoldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 11,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.07)',
  },
  tuneHoldHint: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 8,
    lineHeight: 12,
    color: colors.faint,
  },
  holdButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  holdButtonActive: {
    borderColor: colors.goldBorder,
    backgroundColor: colors.goldSoft,
  },
  holdButtonDisabled: {
    opacity: 0.4,
  },
  holdButtonText: {
    fontFamily: fonts.semibold,
    fontSize: 9,
    color: colors.muted,
  },
  tuneRangeNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    height: 34,
    marginTop: 8,
    paddingHorizontal: 2,
    paddingTop: 2,
  },
  tuneRangeNoteText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 8,
    lineHeight: 12,
  },
  recordHero: {
    padding: 14,
  },
  recordHeroRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  recordHeroCopy: {
    flex: 1,
    minWidth: 0,
  },
  recordLabel: {
    fontFamily: fonts.semibold,
    fontSize: 7,
    letterSpacing: 1.2,
    color: colors.faint,
  },
  recordDetected: {
    fontFamily: fonts.displayBold,
    fontSize: 40,
    lineHeight: 44,
    letterSpacing: -1.2,
    marginTop: 2,
  },
  recordHint: {
    minHeight: 26,
    fontFamily: fonts.regular,
    fontSize: 8.5,
    lineHeight: 13,
    color: colors.muted,
    marginTop: 2,
  },
  recordCount: {
    alignItems: 'flex-end',
    minWidth: 56,
  },
  recordCountValue: {
    fontFamily: fonts.displayBold,
    fontSize: 30,
    lineHeight: 32,
    letterSpacing: -0.8,
    color: colors.teal,
  },
  recordCountLabel: {
    fontFamily: fonts.semibold,
    fontSize: 7,
    letterSpacing: 1.2,
    color: colors.faint,
    marginTop: 1,
  },
  recordActions: {
    flexDirection: 'row',
    gap: 7,
    marginTop: 12,
  },
  recordNoteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.07)',
  },
  recordNoteIndex: {
    width: 24,
    height: 24,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: colors.border,
  },
  recordNoteIndexText: {
    fontFamily: fonts.semibold,
    fontSize: 8,
    color: colors.faint,
  },
  recordNoteCopy: {
    flex: 1,
    minWidth: 0,
  },
  recordNoteName: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.text,
  },
  recordNoteMeta: {
    fontFamily: fonts.regular,
    fontSize: 8,
    color: colors.faint,
    marginTop: 1,
  },
  recordNoteDelete: {
    width: 26,
    height: 26,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.roseBorder,
    backgroundColor: colors.roseSoft,
  },
  recordEmpty: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
  },
  recordEmptyText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 14,
    color: colors.muted,
  },
  recordFieldLabel: {
    fontFamily: fonts.semibold,
    fontSize: 7,
    letterSpacing: 1.2,
    color: colors.faint,
  },
  recordInput: {
    height: 40,
    marginTop: 6,
    paddingHorizontal: 11,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: 'rgba(255,255,255,0.035)',
    fontFamily: fonts.medium,
    fontSize: 11,
    color: colors.text,
  },
  recordTempoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.07)',
  },
  recordTempoCopy: {
    flex: 1,
    minWidth: 0,
  },
  recordTempoHint: {
    fontFamily: fonts.regular,
    fontSize: 8,
    lineHeight: 12,
    color: colors.faint,
    marginTop: 2,
  },
  recordSaveHint: {
    fontFamily: fonts.regular,
    fontSize: 8,
    lineHeight: 12,
    color: colors.faint,
    textAlign: 'center',
    marginTop: 8,
  },
  tuneHero: {
    padding: 14,
  },
  tuneHeroRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  tuneNoteBlock: {
    flex: 1,
    minWidth: 0,
  },
  tuneLabel: {
    fontFamily: fonts.semibold,
    fontSize: 7,
    letterSpacing: 1.2,
    color: colors.faint,
  },
  tuneNoteName: {
    fontFamily: fonts.displayBold,
    fontSize: 44,
    lineHeight: 48,
    letterSpacing: -1.4,
    marginTop: 2,
  },
  tuneNoteSub: {
    minHeight: 28,
    fontFamily: fonts.medium,
    fontSize: 10,
    lineHeight: 14,
    color: colors.muted,
    marginTop: 1,
  },
  tuneCentsBlock: {
    alignItems: 'flex-end',
    minWidth: 64,
  },
  tuneCentsValue: {
    fontFamily: fonts.displayBold,
    fontSize: 30,
    lineHeight: 32,
    letterSpacing: -0.8,
  },
  tuneCentsLabel: {
    fontFamily: fonts.semibold,
    fontSize: 7,
    letterSpacing: 1.2,
    color: colors.faint,
    marginTop: 1,
  },
  centsMeterWrap: {
    marginTop: 12,
  },
  centsMeter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 2,
    height: 16,
  },
  centsTick: {
    flex: 1,
    height: 7,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.10)',
  },
  centsTickCenter: {
    backgroundColor: 'rgba(255,255,255,0.36)',
  },
  centsScale: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 2,
    paddingHorizontal: 1,
  },
  centsScaleText: {
    fontFamily: fonts.regular,
    fontSize: 6.5,
    color: colors.faint,
  },
  tuneMetaRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
    paddingTop: 11,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.07)',
  },
  tuneMeta: {
    flex: 1,
  },
  tuneMetaLabel: {
    fontFamily: fonts.semibold,
    fontSize: 6.5,
    letterSpacing: 1,
    color: colors.faint,
  },
  tuneMetaValue: {
    fontFamily: fonts.semibold,
    fontSize: 10,
    color: colors.text,
    marginTop: 2,
  },
  tuneMicRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
  },
  tuneMicText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 14,
    color: colors.rose,
  },
  stringPicker: {
    flexDirection: 'row',
    gap: 6,
  },
  stringChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.025)',
  },
  stringChipLabel: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    color: colors.muted,
  },
  stringChipNumber: {
    fontFamily: fonts.regular,
    fontSize: 6.5,
    color: colors.faint,
    marginTop: 1,
  },
  stringPickerHint: {
    minHeight: 24,
    fontFamily: fonts.regular,
    fontSize: 8,
    lineHeight: 12,
    color: colors.faint,
    marginTop: 6,
  },
  fretboard: {
    marginTop: 12,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(5,7,10,0.5)',
    overflow: 'hidden',
  },
  fretStringRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 24,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  fretStringRowActive: {
    backgroundColor: 'rgba(255,255,255,0.035)',
  },
  fretStringLabelCell: {
    width: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fretStringLabel: {
    fontFamily: fonts.semibold,
    fontSize: 8,
    color: colors.muted,
  },
  fretCell: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: 'rgba(255,255,255,0.06)',
  },
  fretCellNut: {
    borderLeftWidth: 2,
    borderLeftColor: 'rgba(255,255,255,0.22)',
  },
  fretInlay: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  fretInlayPair: {
    flexDirection: 'row',
    gap: 2,
  },
  fretDot: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: 16,
    height: 16,
    marginTop: -8,
    marginLeft: -8,
    borderRadius: 8,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  fretDotText: {
    fontFamily: fonts.bold,
    fontSize: 6,
    color: '#080b10',
  },
  fretNumberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  fretNumberCell: {
    flex: 1,
    alignItems: 'center',
  },
  fretNumber: {
    fontFamily: fonts.medium,
    fontSize: 6,
    color: colors.faint,
  },
  tuneReferenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
  },
  tuneReferenceHint: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 8,
    lineHeight: 12,
    color: colors.faint,
  },
  tuneControl: {
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.07)',
  },
  tuneControlHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  tuneControlCopy: {
    flex: 1,
    minWidth: 0,
  },
  tuneControlLabel: {
    fontFamily: fonts.semibold,
    fontSize: 10.5,
    color: colors.text,
  },
  tuneControlHint: {
    fontFamily: fonts.regular,
    fontSize: 8,
    lineHeight: 12,
    color: colors.faint,
    marginTop: 2,
  },
  tuneControlValue: {
    fontFamily: fonts.semibold,
    fontSize: 11,
  },
  slider: {
    width: '100%',
    height: 32,
    marginTop: 4,
  },
  segmentRow: {
    flexDirection: 'row',
    gap: 7,
    marginTop: 9,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.025)',
  },
  segmentActive: {
    borderColor: colors.tealBorder,
    backgroundColor: colors.tealSoft,
  },
  segmentText: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.muted,
  },
  segmentTextActive: {
    color: colors.teal,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 9,
    flexWrap: 'wrap',
  },
  stepperLabel: {
    fontFamily: fonts.semibold,
    fontSize: 8,
    letterSpacing: 0.6,
    color: colors.muted,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  stepperButton: {
    width: 26,
    height: 26,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: 'rgba(255,255,255,0.035)',
  },
  stepperValue: {
    minWidth: 52,
    textAlign: 'center',
    fontFamily: fonts.semibold,
    fontSize: 9.5,
    color: colors.text,
  },
  presetRow: {
    flexDirection: 'row',
    gap: 7,
    marginTop: 9,
  },
  presetChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.025)',
  },
  presetChipActive: {
    borderColor: colors.violetBorder,
    backgroundColor: colors.violetSoft,
  },
  presetChipText: {
    fontFamily: fonts.semibold,
    fontSize: 9.5,
    color: colors.muted,
  },
  presetChipTextActive: {
    color: colors.violet,
  },
  takeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.07)',
  },
  takeRowLast: {
    borderBottomWidth: 0,
    paddingBottom: 0,
  },
  takeScore: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: colors.border,
  },
  takeScoreText: {
    fontFamily: fonts.displayBold,
    fontSize: 17,
    letterSpacing: -0.4,
  },
  takeCopy: {
    flex: 1,
    minWidth: 0,
  },
  takeTitle: {
    fontFamily: fonts.semibold,
    fontSize: 10,
    color: colors.text,
  },
  takeMeta: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    color: colors.faint,
    marginTop: 2,
  },
  emptyTakes: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
  },
  emptyTakesText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 14,
    color: colors.muted,
  },
  footerNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 18,
    paddingHorizontal: 4,
  },
  footerText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 8.5,
    lineHeight: 13.5,
    color: colors.faint,
  },
  gameRoot: {
    flex: 1,
    backgroundColor: colors.bgDeep,
  },
  gameContent: {
    flex: 1,
    paddingHorizontal: 14,
  },
  gameHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  gameQuit: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.035)',
  },
  gameTitles: {
    flex: 1,
    minWidth: 0,
  },
  gameTitle: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.text,
    letterSpacing: -0.2,
  },
  gameSub: {
    fontFamily: fonts.medium,
    fontSize: 7.5,
    letterSpacing: 1.2,
    color: colors.faint,
    marginTop: 2,
  },
  gameScore: {
    alignItems: 'flex-end',
  },
  gameScoreValue: {
    fontFamily: fonts.displayBold,
    fontSize: 21,
    lineHeight: 22,
    color: colors.text,
    letterSpacing: -0.5,
  },
  gameScoreTotal: {
    fontFamily: fonts.medium,
    fontSize: 10,
    color: colors.faint,
  },
  gameScoreLabel: {
    fontFamily: fonts.semibold,
    fontSize: 6.5,
    letterSpacing: 1,
    color: colors.faint,
    marginTop: 1,
  },
  gameProgress: {
    marginTop: 10,
  },
  learnBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
    padding: 10,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.tealBorder,
    backgroundColor: colors.tealSoft,
  },
  learnPrompt: {
    flex: 1,
    minWidth: 0,
  },
  learnPromptLabel: {
    fontFamily: fonts.semibold,
    fontSize: 6.5,
    letterSpacing: 1.3,
    color: colors.teal,
  },
  learnPromptNote: {
    fontFamily: fonts.displayBold,
    fontSize: 22,
    lineHeight: 24,
    color: colors.text,
    letterSpacing: -0.5,
  },
  learnPromptSub: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    color: colors.muted,
    marginTop: 1,
  },
  learnWrong: {
    fontFamily: fonts.medium,
    fontSize: 8.5,
    color: colors.rose,
    marginTop: 2,
  },
  learnActions: {
    flexDirection: 'row',
    gap: 6,
  },
  smallButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  smallButtonText: {
    fontFamily: fonts.semibold,
    fontSize: 9,
    color: colors.teal,
  },
  performBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.02)',
  },
  performHeard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  performHeardLabel: {
    fontFamily: fonts.semibold,
    fontSize: 6.5,
    letterSpacing: 1,
    color: colors.faint,
  },
  performHeardNote: {
    fontFamily: fonts.displayBold,
    fontSize: 15,
    color: colors.teal,
    minWidth: 32,
  },
  performMeter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 3,
  },
  performMeterBar: {
    width: 5,
    height: 7,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  track: {
    flex: 1,
    marginTop: 10,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(6,9,14,0.72)',
    overflow: 'hidden',
    minHeight: 220,
  },
  lanes: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
  },
  lane: {
    flex: 1,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: 'rgba(255,255,255,0.05)',
  },
  laneHeader: {
    flexDirection: 'row',
    marginTop: 9,
    marginBottom: 2,
    paddingHorizontal: 2,
  },
  laneHeaderCell: {
    flex: 1,
    alignItems: 'center',
  },
  laneHeaderText: {
    fontFamily: fonts.semibold,
    fontSize: 8,
    letterSpacing: 1.6,
  },
  trackFadeTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 52,
  },
  trackFadeBottom: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 42,
  },
  tile: {
    position: 'absolute',
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    overflow: 'hidden',
  },
  tileFret: {
    fontFamily: fonts.displayBold,
    fontSize: 24,
    lineHeight: 27,
    letterSpacing: -0.6,
  },
  tileNote: {
    fontFamily: fonts.medium,
    fontSize: 7.5,
    letterSpacing: 0.4,
    color: 'rgba(255,255,255,0.72)',
    marginTop: 1,
  },
  tileTechnique: {
    fontFamily: fonts.semibold,
    fontSize: 5.5,
    letterSpacing: 1,
    color: 'rgba(255,255,255,0.5)',
    marginTop: 1,
  },
  tileHit: {
    backgroundColor: 'rgba(214,222,233,0.20)',
    borderColor: 'rgba(232,238,246,0.55)',
  },
  tileHitFret: {
    color: 'rgba(240,244,249,0.85)',
  },
  tileHitNote: {
    fontFamily: fonts.medium,
    fontSize: 7.5,
    letterSpacing: 0.4,
    color: 'rgba(240,244,249,0.55)',
    marginTop: 1,
  },
  tileHitTechnique: {
    fontFamily: fonts.semibold,
    fontSize: 5.5,
    letterSpacing: 1,
    color: 'rgba(240,244,249,0.45)',
    marginTop: 1,
  },
  hitLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 2,
    backgroundColor: colors.gold2,
    opacity: 0.85,
    flexDirection: 'row',
    alignItems: 'center',
  },
  hitLineGlow: {
    position: 'absolute',
    top: -7,
    left: 0,
    right: 0,
    height: 16,
    backgroundColor: 'rgba(246,217,168,0.12)',
  },
  hitMarkerWrap: {
    flex: 1,
    alignItems: 'center',
  },
  hitMarker: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    marginTop: -15,
  },
  judgement: {
    position: 'absolute',
    left: 0,
    right: 0,
    textAlign: 'center',
    fontFamily: fonts.bold,
    fontSize: 19,
    letterSpacing: 2.2,
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 8,
  },
  countOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(4,6,9,0.55)',
  },
  countNumber: {
    fontFamily: fonts.displayBold,
    fontSize: 92,
    lineHeight: 96,
    color: colors.gold2,
    letterSpacing: -2,
  },
  countLabel: {
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 4,
    color: colors.gold,
  },
  countHint: {
    fontFamily: fonts.regular,
    fontSize: 9,
    color: colors.muted,
    marginTop: 6,
  },
  micWarning: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 9,
    borderRadius: 9,
    backgroundColor: 'rgba(60,12,22,0.92)',
    borderWidth: 1,
    borderColor: colors.roseBorder,
  },
  micWarningText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 8.5,
    color: colors.rose,
  },
  gameFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 9,
    paddingHorizontal: 4,
  },
  gameFooterText: {
    fontFamily: fonts.regular,
    fontSize: 7.5,
    color: colors.faint,
  },
  gameFooterDot: {
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.faint,
  },
  resultHero: {
    alignItems: 'center',
    paddingVertical: 22,
    paddingHorizontal: 16,
  },
  resultScore: {
    fontFamily: fonts.displayBold,
    fontSize: 46,
    lineHeight: 48,
    letterSpacing: -1.8,
  },
  resultScoreLabel: {
    fontFamily: fonts.semibold,
    fontSize: 7,
    letterSpacing: 1.5,
    color: colors.faint,
    marginTop: 1,
  },
  resultTitle: {
    fontFamily: fonts.displayBold,
    fontSize: 21,
    letterSpacing: -0.4,
    color: colors.text,
    marginTop: 12,
  },
  resultSub: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    color: colors.muted,
    marginTop: 4,
    textAlign: 'center',
  },
  resultChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
    marginTop: 12,
  },
  resultStats: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  resultStat: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.025)',
  },
  resultStatLabel: {
    fontFamily: fonts.semibold,
    fontSize: 7,
    letterSpacing: 1.2,
    color: colors.faint,
  },
  resultStatValue: {
    fontFamily: fonts.displayBold,
    fontSize: 23,
    letterSpacing: -0.5,
    marginTop: 2,
  },
  xpCard: {
    padding: 14,
    marginTop: 10,
  },
  xpRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  xpCopy: {
    flex: 1,
    minWidth: 0,
  },
  xpTitle: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    color: colors.text,
  },
  xpBody: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    lineHeight: 13,
    color: colors.muted,
    marginTop: 3,
  },
  xpMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 11,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.07)',
  },
  xpMeta: {
    fontFamily: fonts.regular,
    fontSize: 8,
    color: colors.faint,
  },
  problemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.07)',
  },
  problemNote: {
    flex: 1,
    minWidth: 0,
  },
  problemNoteName: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.text,
  },
  problemNoteMeta: {
    fontFamily: fonts.regular,
    fontSize: 8,
    color: colors.faint,
    marginTop: 1,
  },
  problemHeard: {
    fontFamily: fonts.regular,
    fontSize: 8,
    color: colors.muted,
    marginRight: 2,
  },
  cleanCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginTop: 16,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.tealBorder,
    backgroundColor: colors.tealSoft,
  },
  cleanText: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 9.5,
    lineHeight: 14,
    color: colors.teal,
  },
  resultActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 20,
  },
  pressed: {
    opacity: 0.65,
  },
});
