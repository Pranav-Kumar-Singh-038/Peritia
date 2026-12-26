import Slider from '@react-native-community/slider';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { LinearGradient } from 'expo-linear-gradient';
import * as Sharing from 'expo-sharing';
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
  BackHandler,
  PermissionsAndroid,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  RiffAudio,
  isRiffAudioAvailable,
  type RiffNoteEndEvent,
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
import { RIFF_CHARTS, STRING_LABELS } from '../data/riffCharts';
import {
  barCountForChart,
  beatsPerBar,
  buildRiffChartFromNotes,
  fretForMidiOnString,
  midiToFrequency,
  midiToNoteName,
  minRmsToDb,
  openStringMidisForChart,
  placeMidiOnGuitar,
  sensitivityToMinRms,
  slideLabel,
  stringLabel,
} from '../logic/riff';
import {
  createFollowRun,
  finishFollowRun,
  processFollowNote,
  recordFollowNoteEnd,
  restartFollowBar,
  skipFollowNote,
  summarizeFollowRun,
  type RiffFollowFeedback,
  type RiffFollowRun,
  type RiffFollowSummary,
} from '../logic/riffFollow';
import {
  formatRecordingDuration,
  formatRecordingSize,
  isRiffRecordingArtifactName,
  riffRecordingDirectory,
  riffTakeRecordingUri,
} from '../logic/riffRecording';
import {
  buildRiffLibrary,
  parseRiffChartFile,
  resolveActiveRiffChartId,
  riffExportFileName,
  serializeRiffChartFile,
  type RiffLibraryItem,
} from '../logic/riffLibrary';
import { useApp } from '../state/AppState';
import { makeId } from '../state/factory';
import { colors, fonts, radii } from '../theme';
import type {
  AppSettings,
  RiffChart,
  RiffFollowWrongAttempt,
  RiffNote,
  RiffNoteGrade,
  RiffNoteResult,
  RiffTake,
} from '../types';
import { formatDate } from '../utils/date';
import { clamp } from '../utils/format';

const RECORD_DEBOUNCE_MS = 240;
const FOLLOW_DEBOUNCE_MS = 90;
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

const FOLLOW_GRADE_COLOR: Partial<Record<RiffNoteGrade, string>> = {
  hit: colors.teal,
  skipped: colors.gold,
  missed: colors.rose,
  miss: colors.rose,
  wrong: colors.rose,
  perfect: colors.gold2,
  good: colors.teal,
  late: colors.gold,
};

const FOLLOW_GRADE_LABEL: Partial<Record<RiffNoteGrade, string>> = {
  hit: 'MATCHED',
  skipped: 'SKIPPED',
  missed: 'MISSED',
  miss: 'MISSED',
  wrong: 'WRONG',
  perfect: 'PERFECT',
  good: 'GOOD',
  late: 'LATE',
};

type Phase = 'lobby' | 'follow' | 'tune' | 'record' | 'results';

type MicStatus = 'idle' | 'starting' | 'on' | 'denied' | 'error' | 'unavailable';

interface RiffEngine {
  phase: Phase;
  startedAt: number;
  run: RiffFollowRun;
  lastHandledAt: number;
}

interface SavedTake {
  take: RiffTake;
  xp: number;
  levelsGained: number;
}

type FollowFeedbackView =
  | (Extract<RiffFollowFeedback, { kind: 'hit' }> & { key: number })
  | (Extract<RiffFollowFeedback, { kind: 'wrong' }> & { key: number });

interface FollowResultState {
  summary: RiffFollowSummary;
  run: RiffFollowRun;
  saved: SavedTake | null;
}

type TakeRecordingStatus =
  | 'recording'
  | 'finalizing'
  | 'ready'
  | 'unavailable'
  | 'discarded';

interface TakeRecordingState {
  status: TakeRecordingStatus;
  uri: string | null;
  durationMs: number;
  byteSize: number;
  message: string | null;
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
    startedAt: 0,
    run: createFollowRun(),
    lastHandledAt: 0,
  };
}

function scoreColor(score: number): string {
  if (score >= 85) return colors.green;
  if (score >= 65) return colors.gold;
  return colors.rose;
}

function accuracyLabel(accuracy: number, speedPercent: number | null): string {
  if (accuracy >= 96) {
    return speedPercent !== null && speedPercent >= 95
      ? 'Clean and up to speed'
      : speedPercent !== null
        ? 'Clean at your pace'
        : 'Clean take';
  }
  if (accuracy >= 85) return 'Strong take';
  if (accuracy >= 65) return 'Getting there';
  if (accuracy >= 35) return 'Keep shaping it';
  return 'Start with the tab';
}

function followGradeColor(grade: RiffNoteGrade): string {
  return FOLLOW_GRADE_COLOR[grade] ?? colors.faint;
}

function followGradeLabel(grade: RiffNoteGrade): string {
  return FOLLOW_GRADE_LABEL[grade] ?? grade.toUpperCase();
}

function liveFollowStats(run: RiffFollowRun): {
  hits: number;
  totalProcessed: number;
  averageBpm: number | null;
} {
  let hits = 0;
  let totalProcessed = 0;
  let intervalBeats = 0;
  let intervalMs = 0;
  for (const result of Object.values(run.results)) {
    totalProcessed += 1;
    if (result.grade === 'hit') {
      hits += 1;
      if (
        typeof result.intervalBeats === 'number' &&
        result.intervalBeats > 0 &&
        typeof result.intervalMs === 'number' &&
        result.intervalMs > 0
      ) {
        intervalBeats += result.intervalBeats;
        intervalMs += result.intervalMs;
      }
    }
  }
  return {
    hits,
    totalProcessed,
    averageBpm:
      intervalBeats > 0 && intervalMs > 0
        ? (60000 * intervalBeats) / intervalMs
        : null,
  };
}

export function RiffTrainerScreen({
  chartId,
  onBack,
  onOpenEditor,
}: {
  chartId?: string;
  onBack: () => void;
  onOpenEditor?: (chartId?: string) => void;
}) {
  const {
    state,
    saveRiffTake,
    updateSettings,
    saveRiffChart,
    deleteRiffChart,
    resetRiffChart,
    showToast,
  } = useApp();
  const insets = useSafeAreaInsets();
  const library = useMemo(
    () => buildRiffLibrary(state?.customRiffs),
    [state?.customRiffs],
  );
  const allCharts = useMemo(
    () => library.map((item) => item.chart),
    [library],
  );
  const [activeChartId, setActiveChartId] = useState(() =>
    resolveActiveRiffChartId(
      state?.settings.riffActiveChartId ?? chartId,
      state?.customRiffs,
    ),
  );
  const activeItem = useMemo(
    () => library.find((item) => item.chart.id === activeChartId) ?? library[0],
    [activeChartId, library],
  );
  const chart = useMemo(
    () => activeItem?.chart ?? allCharts[0] ?? RIFF_CHARTS[0],
    [activeItem, allCharts],
  );
  const lanes = useMemo(
    () => [...new Set(chart.notes.map((note) => note.string))].sort((a, b) => a - b),
    [chart.notes],
  );
  const [exportingId, setExportingId] = useState<string | null>(null);

  useEffect(() => {
    if (!state?.settings.riffActiveChartId) return;
    const settingsActive = resolveActiveRiffChartId(
      state.settings.riffActiveChartId,
      state.customRiffs,
    );
    if (
      settingsActive !== activeChartId &&
      library.some((item) => item.chart.id === settingsActive)
    ) {
      setActiveChartId(settingsActive);
    }
  }, [activeChartId, library, state?.customRiffs, state?.settings.riffActiveChartId]);
  const calibration = state?.settings.riffCalibrationMs ?? 80;

  const engineRef = useRef<RiffEngine>(createEngine());
  const finishRunRef = useRef<() => void>(() => {});
  const handleNoteRef = useRef<(event: RiffNoteEvent) => void>(() => {});
  const handleNoteEndRef = useRef<(event: RiffNoteEndEvent) => void>(() => {});
  const finishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressUntilRef = useRef(0);
  const lastPitchRef = useRef<number | null>(null);
  const pitchClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recordPausedRef = useRef(false);
  const tuneDisplayMidiRef = useRef<number | null>(null);
  const tuneCandidateRef = useRef<{ midi: number; since: number } | null>(null);

  const [, forceRender] = useReducer((value: number) => value + 1, 0);
  const [phase, setPhase] = useState<Phase>('lobby');
  const [micStatus, setMicStatus] = useState<MicStatus>('idle');
  const [micError, setMicError] = useState<string | null>(null);
  const [levelDb, setLevelDb] = useState(-90);
  const [detected, setDetected] = useState<{ midi: number; confidence: number } | null>(null);
  const [feedback, setFeedback] = useState<FollowFeedbackView | null>(null);
  const [result, setResult] = useState<FollowResultState | null>(null);
  const [takeRecording, setTakeRecording] = useState<TakeRecordingState | null>(null);
  const [sharingRecording, setSharingRecording] = useState(false);
  const recordingRef = useRef<TakeRecordingState | null>(null);
  const mountedRef = useRef(true);
  const [tuneDetected, setTuneDetected] = useState<TuneDetection | null>(null);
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

  const clearFeedback = useCallback(() => {
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
  }, []);

  const showFeedback = useCallback(
    (next: RiffFollowFeedback) => {
      clearFeedback();
      setFeedback({ ...next, key: Date.now() });
      feedbackTimerRef.current = setTimeout(
        () => {
          feedbackTimerRef.current = null;
          setFeedback(null);
        },
        next.kind === 'wrong' ? 1500 : 1000,
      );
    },
    [clearFeedback],
  );

  const clearFinishTimer = useCallback(() => {
    if (finishTimerRef.current) {
      clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
  }, []);

  const scheduleFinish = useCallback(
    (delayMs: number) => {
      clearFinishTimer();
      finishTimerRef.current = setTimeout(() => {
        finishTimerRef.current = null;
        finishRunRef.current();
      }, delayMs);
    },
    [clearFinishTimer],
  );

  const cleanupRecordingsDirectory = useCallback(async () => {
    const cacheDirectory = FileSystem.cacheDirectory;
    if (!cacheDirectory) return;
    const directory = riffRecordingDirectory(cacheDirectory);
    try {
      const names = await FileSystem.readDirectoryAsync(directory);
      await Promise.all(
        names
          .filter(isRiffRecordingArtifactName)
          .map((name) =>
            FileSystem.deleteAsync(`${directory}${name}`, { idempotent: true }).catch(
              () => {},
            ),
          ),
      );
    } catch {
      // Directory is created by the native recorder and may not exist yet.
    }
  }, []);

  const deleteRecordingUri = useCallback(async (uri: string | null): Promise<void> => {
    if (!uri) return;
    try {
      await FileSystem.deleteAsync(uri, { idempotent: true });
    } catch {
      // The recordings directory is cleaned again when leaving Results.
    }
  }, []);

  const discardTakeRecording = useCallback(
    (afterStop?: Promise<unknown>): Promise<void> => {
      const current = recordingRef.current;
      recordingRef.current = null;
      setTakeRecording(null);
      setSharingRecording(false);
      const uri = current?.uri ?? null;
      if (!uri) return Promise.resolve();
      if (afterStop) {
        return afterStop
          .catch(() => {})
          .then(() => deleteRecordingUri(uri));
      }
      return deleteRecordingUri(uri);
    },
    [deleteRecordingUri],
  );

  const beginTakeRecording = useCallback(async (title: string, startedAt: number) => {
    const cacheDirectory = FileSystem.cacheDirectory;
    if (!isRiffAudioAvailable || !cacheDirectory) {
      const unavailable: TakeRecordingState = {
        status: 'unavailable',
        uri: null,
        durationMs: 0,
        byteSize: 0,
        message: 'Local audio recording is not available on this device.',
      };
      recordingRef.current = unavailable;
      setTakeRecording(unavailable);
      return;
    }
    const uri = riffTakeRecordingUri(cacheDirectory, title, new Date(startedAt));
    const nativePath = uri.replace(/^file:\/\//, '');
    const recording: TakeRecordingState = {
      status: 'recording',
      uri,
      durationMs: 0,
      byteSize: 0,
      message: null,
    };
    recordingRef.current = recording;
    setTakeRecording(recording);
    try {
      await RiffAudio.startAudioRecording(nativePath);
    } catch (error) {
      if (recordingRef.current?.uri === uri) {
        const unavailable: TakeRecordingState = {
          status: 'unavailable',
          uri: null,
          durationMs: 0,
          byteSize: 0,
          message:
            error instanceof Error
              ? error.message
              : 'Could not start the take recording.',
        };
        recordingRef.current = unavailable;
        setTakeRecording(unavailable);
      }
      deleteRecordingUri(uri);
    }
  }, [deleteRecordingUri]);

  const finishRun = useCallback(() => {
    const engine = engineRef.current;
    if (engine.phase !== 'follow') return;
    clearFinishTimer();
    clearFeedback();
    setFeedback(null);
    const now = Date.now();
    const finished = finishFollowRun(engine.run, chart, now);
    const nextSummary = summarizeFollowRun(finished, chart);
    const saved = saveRiffTake({
      chartId: chart.id,
      chartTitle: chart.title,
      mode: 'follow',
      tempo: chart.tempo,
      pitchAccuracy: nextSummary.pitchAccuracy,
      timingAccuracy: 0,
      score: Math.round(nextSummary.pitchAccuracy),
      streak: nextSummary.streak,
      notesHit: nextSummary.notesHit,
      notesTotal: nextSummary.notesTotal,
      durationMs: nextSummary.durationMs,
      calibrationMs: calibration,
      noteResults: chart.notes.map(
        (_, index) => finished.results[index],
      ),
      averageBpm: nextSummary.averageBpm ?? undefined,
      speedPercent: nextSummary.speedPercent ?? undefined,
      wrongAttempts: finished.wrongAttempts,
      skippedCount: nextSummary.skipped,
      missedCount: nextSummary.missed,
      hesitationCount: nextSummary.hesitationCount,
    });
    const recordingAtFinish = recordingRef.current;
    const wasRecording = recordingAtFinish?.status === 'recording';
    if (wasRecording && recordingAtFinish) {
      const finalizing: TakeRecordingState = {
        ...recordingAtFinish,
        status: 'finalizing',
      };
      recordingRef.current = finalizing;
      setTakeRecording(finalizing);
    }
    engine.phase = 'results';
    engine.run = finished;
    setDetected(null);
    resetTuneDisplay();
    setLevelDb(-90);
    setResult({ summary: nextSummary, run: finished, saved });
    setPhase('results');
    forceRender();

    const finalizedUri = recordingAtFinish?.uri ?? null;
    void (async () => {
      let result: Awaited<ReturnType<typeof RiffAudio.stopAudioRecording>> = null;
      let stopError: string | null = null;
      if (wasRecording) {
        try {
          result = await RiffAudio.stopAudioRecording();
        } catch (error) {
          stopError =
            error instanceof Error
              ? error.message
              : 'Could not finalize the recording.';
        }
      }
      try {
        await RiffAudio.stop();
      } catch {
        // The take is already saved; mic shutdown errors are harmless here.
      }
      if (mountedRef.current) setMicStatus('idle');
      if (!wasRecording) return;
      const current = recordingRef.current;
      if (
        !finalizedUri ||
        current?.status !== 'finalizing' ||
        current.uri !== finalizedUri
      ) {
        if (result?.path) {
          deleteRecordingUri(
            result.path.startsWith('file://')
              ? result.path
              : `file://${result.path}`,
          );
        }
        return;
      }
      const resultUri = result?.path
        ? result.path.startsWith('file://')
          ? result.path
          : `file://${result.path}`
        : finalizedUri;
      if (
        stopError ||
        !result ||
        result.error ||
        result.durationMs <= 0 ||
        result.byteSize <= 44
      ) {
        const unavailable: TakeRecordingState = {
          status: 'unavailable',
          uri: null,
          durationMs: 0,
          byteSize: 0,
          message: stopError ?? result?.error ?? 'No audio was captured.',
        };
        recordingRef.current = unavailable;
        setTakeRecording(unavailable);
        deleteRecordingUri(resultUri);
        return;
      }
      const ready: TakeRecordingState = {
        status: 'ready',
        uri: resultUri,
        durationMs: result.durationMs,
        byteSize: result.byteSize,
        message: null,
      };
      recordingRef.current = ready;
      setTakeRecording(ready);
    })();
  }, [
    calibration,
    chart,
    clearFeedback,
    clearFinishTimer,
    deleteRecordingUri,
    resetTuneDisplay,
    saveRiffTake,
  ]);

  const saveTakeRecording = useCallback(async () => {
    const current = recordingRef.current;
    if (
      sharingRecording ||
      !current ||
      current.status !== 'ready' ||
      !current.uri
    ) {
      return;
    }
    setSharingRecording(true);
    try {
      if (!(await Sharing.isAvailableAsync())) {
        showToast('Sharing is not available on this device.', 'danger');
        return;
      }
      await Sharing.shareAsync(current.uri, {
        mimeType: 'audio/wav',
        dialogTitle: 'Save recording',
        UTI: 'com.microsoft.waveform-audio',
      });
    } catch {
      showToast('Could not share that recording.', 'danger');
    } finally {
      if (mountedRef.current) setSharingRecording(false);
    }
  }, [sharingRecording, showToast]);

  const discardResultRecording = useCallback(async () => {
    const current = recordingRef.current;
    if (!current || current.status !== 'ready') return;
    const uri = current.uri;
    const discarded: TakeRecordingState = {
      ...current,
      status: 'discarded',
      uri: null,
    };
    recordingRef.current = discarded;
    setTakeRecording(discarded);
    if (!uri) return;
    try {
      await FileSystem.deleteAsync(uri, { idempotent: true });
    } catch {
      // The temp file is also cleaned when leaving Results.
    }
  }, []);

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

      if (engine.phase !== 'follow') return;
      if (now - engine.lastHandledAt < FOLLOW_DEBOUNCE_MS) return;

      const outcome = processFollowNote(engine.run, chart, event, {
        calibrationMs: calibration,
      });
      if (!outcome.feedback) return;
      engine.lastHandledAt = now;
      engine.run = outcome.run;
      const nextFeedback = outcome.feedback;
      showFeedback(nextFeedback);
      if (engine.run.cursor >= chart.notes.length) {
        scheduleFinish(800);
      }
      forceRender();
    },
    [calibration, chart, scheduleFinish, showFeedback],
  );

  useEffect(() => {
    handleNoteRef.current = handleNote;
  }, [handleNote]);

  const handleNoteEnd = useCallback(
    (event: RiffNoteEndEvent) => {
      const engine = engineRef.current;
      if (engine.phase !== 'follow') return;
      engine.run = recordFollowNoteEnd(engine.run, event, {
        calibrationMs: calibration,
      });
    },
    [calibration],
  );

  useEffect(() => {
    handleNoteEndRef.current = handleNoteEnd;
  }, [handleNoteEnd]);

  useEffect(() => {
    const noteSub = RiffAudio.addNoteListener((event) => handleNoteRef.current(event));
    const noteEndSub = RiffAudio.addNoteEndListener((event) =>
      handleNoteEndRef.current(event),
    );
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
      noteEndSub?.remove();
      levelSub?.remove();
      pitchSub?.remove();
      errorSub?.remove();
    };
  }, []);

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
              'Peritia listens to your guitar to follow the tab and measure accuracy and speed. Audio is processed on this device and is never uploaded.',
            buttonPositive: 'Allow',
            buttonNegative: 'Not now',
          },
        );
        if (permission !== PermissionsAndroid.RESULTS.GRANTED) {
          setMicStatus('denied');
          setMicError('Microphone permission is required for Follow mode.');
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

  const startFollow = useCallback(async () => {
    const ready = await ensureMic();
    if (!ready) return;
    clearFeedback();
    clearFinishTimer();
    setFeedback(null);
    suppressUntilRef.current = 0;
    await discardTakeRecording();
    const engine = engineRef.current;
    const now = Date.now();
    engine.phase = 'follow';
    engine.startedAt = now;
    engine.run = createFollowRun(now, chart.id);
    engine.lastHandledAt = 0;
    setResult(null);
    resetTuneDisplay();
    await beginTakeRecording(chart.title, now);
    setPhase('follow');
    forceRender();
  }, [
    beginTakeRecording,
    chart.id,
    chart.title,
    clearFeedback,
    clearFinishTimer,
    discardTakeRecording,
    ensureMic,
    resetTuneDisplay,
  ]);

  const quitToLobby = useCallback(() => {
    void discardTakeRecording();
    const engine = engineRef.current;
    engine.phase = 'lobby';
    engine.startedAt = 0;
    engine.run = createFollowRun();
    engine.lastHandledAt = 0;
    clearFeedback();
    clearFinishTimer();
    setFeedback(null);
    setResult(null);
    setPhase('lobby');
    setRecordNotes([]);
    setRecordTitle('');
    setRecordTempo(100);
    setRecordPaused(false);
    recordPausedRef.current = false;
    resetTuneDisplay();
    forceRender();
  }, [clearFeedback, clearFinishTimer, discardTakeRecording, resetTuneDisplay]);

  const leaveFollow = useCallback(() => {
    const engine = engineRef.current;
    if (engine.phase !== 'follow') return;
    const started = engine.run.cursor > 0 || engine.run.wrongAttempts.length > 0;
    if (!started) {
      RiffAudio.stop().catch(() => {});
      setMicStatus('idle');
      setDetected(null);
      setLevelDb(-90);
      quitToLobby();
      return;
    }
    Alert.alert(
      'Leave Follow mode?',
      'Finish saves this take. Discard drops it and leaves the tab where it is.',
      [
        { text: 'Keep playing', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => {
            RiffAudio.stop().catch(() => {});
            setMicStatus('idle');
            setDetected(null);
            setLevelDb(-90);
            quitToLobby();
          },
        },
        { text: 'Finish take', onPress: () => finishRunRef.current() },
      ],
    );
  }, [quitToLobby]);

  const skipCurrent = useCallback(() => {
    const engine = engineRef.current;
    if (engine.phase !== 'follow') return;
    engine.run = skipFollowNote(engine.run, chart);
    setFeedback(null);
    if (engine.run.cursor >= chart.notes.length) {
      scheduleFinish(500);
    }
    forceRender();
  }, [chart, scheduleFinish]);

  const restartCurrentBar = useCallback(() => {
    const engine = engineRef.current;
    if (engine.phase !== 'follow') return;
    clearFinishTimer();
    engine.run = restartFollowBar(engine.run, chart);
    setFeedback(null);
    forceRender();
  }, [chart, clearFinishTimer]);

  const playReference = useCallback((midi: number) => {
    suppressUntilRef.current = Date.now() + 1000;
    RiffAudio.playTone(midiToFrequency(midi), 700);
  }, []);

  const hearCurrent = useCallback(() => {
    const run = engineRef.current.run;
    const note = chart.notes[run.cursor];
    if (note) playReference(note.midi);
  }, [chart.notes, playReference]);

  const testTone = useCallback(() => {
    RiffAudio.playTone(midiToFrequency(64), 800);
  }, []);

  const startTune = useCallback(async () => {
    clearFeedback();
    clearFinishTimer();
    const engine = engineRef.current;
    engine.phase = 'tune';
    engine.startedAt = 0;
    engine.run = createFollowRun();
    engine.lastHandledAt = 0;
    setFeedback(null);
    setPhase('tune');
    setResult(null);
    resetTuneDisplay();
    forceRender();
    await ensureMic();
  }, [clearFeedback, clearFinishTimer, ensureMic, resetTuneDisplay]);

  const startRecording = useCallback(async () => {
    clearFeedback();
    clearFinishTimer();
    const engine = engineRef.current;
    engine.phase = 'record';
    engine.startedAt = 0;
    engine.run = createFollowRun();
    engine.lastHandledAt = 0;
    suppressUntilRef.current = 0;
    recordPausedRef.current = false;
    setRecordNotes([]);
    setRecordTitle(`My riff ${(state?.customRiffs.length ?? 0) + 1}`);
    setRecordTempo(100);
    setRecordPaused(false);
    setPhase('record');
    setResult(null);
    setFeedback(null);
    resetTuneDisplay();
    forceRender();
    await ensureMic();
  }, [
    clearFeedback,
    clearFinishTimer,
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
      id: makeId('riff'),
      title: recordTitle,
      tempo: recordTempo,
      notes: recordNotes,
      createdAt: new Date().toISOString(),
    });
    if (!saveRiffChart(nextChart)) return;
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
      clearFeedback();
      clearFinishTimer();
      setPhase('lobby');
      setResult(null);
      setFeedback(null);
      resetTuneDisplay();
      forceRender();
    },
    [clearFeedback, clearFinishTimer, resetTuneDisplay, updateSettings],
  );

  const confirmResetRiff = useCallback(
    (item: RiffChart) => {
      Alert.alert(
        'Reset to bundled default?',
        `Your local edits to "${item.title}" will be discarded and the bundled chart restored.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Reset',
            style: 'destructive',
            onPress: () => resetRiffChart(item.id),
          },
        ],
      );
    },
    [resetRiffChart],
  );

  const confirmDeleteRiff = useCallback(
    (item: RiffChart) => {
      Alert.alert('Delete riff?', `"${item.title}" will be removed from the library.`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            const fallback = library.find(
              (entry) => entry.chart.id !== item.id,
            )?.chart.id;
            deleteRiffChart(item.id);
            if (activeChartId === item.id && fallback) {
              setActiveChartId(fallback);
            }
          },
        },
      ]);
    },
    [activeChartId, deleteRiffChart, library],
  );

  const exportRiff = useCallback(
    async (item: RiffChart) => {
      if (exportingId) return;
      setExportingId(item.id);
      try {
        const directory = FileSystem.cacheDirectory;
        if (!directory) {
          showToast('No writable cache directory available.', 'danger');
          return;
        }
        const fileUri = `${directory}${riffExportFileName(item)}`;
        await FileSystem.writeAsStringAsync(
          fileUri,
          serializeRiffChartFile(item),
        );
        if (!(await Sharing.isAvailableAsync())) {
          showToast('Sharing is not available on this device.', 'danger');
          return;
        }
        await Sharing.shareAsync(fileUri, {
          mimeType: 'application/json',
          dialogTitle: `Export ${item.title}`,
          UTI: 'public.json',
        });
      } catch {
        showToast('Could not export that riff.', 'danger');
      } finally {
        setExportingId(null);
      }
    },
    [exportingId, showToast],
  );

  const importRiff = useCallback(async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'text/plain'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled || !picked.assets.length) return;
      const json = await FileSystem.readAsStringAsync(picked.assets[0].uri);
      const outcome = parseRiffChartFile(json, { fallbackId: makeId('riff') });
      if (!outcome.ok) {
        Alert.alert('Import failed', outcome.errors.slice(0, 8).join('\n'));
        return;
      }
      const incoming = outcome.chart;
      const currentLibrary = buildRiffLibrary(state?.customRiffs);
      const collision = currentLibrary.find(
        (item) => item.chart.id === incoming.id,
      );
      if (collision) {
        Alert.alert(
          'Riff already exists',
          `"${collision.chart.title}" (${incoming.id}) is already in your library.`,
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Import as copy',
              onPress: () => {
                const copy: RiffChart = {
                  ...incoming,
                  id: makeId('riff'),
                  title: `${incoming.title} (copy)`.slice(0, 80),
                  custom: true,
                };
                if (saveRiffChart(copy)) setActiveChartId(copy.id);
              },
            },
            {
              text: collision.builtIn ? 'Replace bundled' : 'Replace',
              style: 'destructive',
              onPress: () => {
                const replacement: RiffChart = {
                  ...incoming,
                  id: collision.chart.id,
                  custom: !collision.builtIn,
                };
                if (saveRiffChart(replacement)) {
                  setActiveChartId(collision.chart.id);
                }
              },
            },
          ],
        );
        return;
      }
      if (saveRiffChart(incoming)) setActiveChartId(incoming.id);
    } catch {
      showToast('Could not import that file.', 'danger');
    }
  }, [saveRiffChart, showToast, state?.customRiffs]);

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

  useEffect(() => {
    mountedRef.current = true;
    void cleanupRecordingsDirectory();
    return () => {
      mountedRef.current = false;
      recordingRef.current = null;
      clearFeedback();
      clearFinishTimer();
      RiffAudio.stop()
        .catch(() => {})
        .finally(() => {
          void cleanupRecordingsDirectory();
        });
    };
  }, [cleanupRecordingsDirectory, clearFeedback, clearFinishTimer]);

  if (phase === 'results' && result) {
    return (
      <ResultsView
        chart={chart}
        summary={result.summary}
        run={result.run}
        saved={result.saved}
        recording={takeRecording}
        savingRecording={sharingRecording}
        onSaveRecording={() => void saveTakeRecording()}
        onDiscardRecording={() => void discardResultRecording()}
        onBack={() => {
          void discardTakeRecording();
          onBack();
        }}
        onReplay={() => void startFollow()}
        onReview={() => quitToLobby()}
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
        openStringMidis={openStringMidisForChart(chart)}
        tuningLabel={chart.tuning}
        updateSettings={(next) => updateSettings(next, { silent: true })}
        onBack={quitToLobby}
        onToggleMic={toggleMic}
      />
    );
  }

  if (phase === 'follow') {
    return (
      <FollowView
        chart={chart}
        run={engineRef.current.run}
        feedback={feedback}
        detected={detected}
        levelDb={levelDb}
        micStatus={micStatus}
        micError={micError}
        calibration={calibration}
        recordingAudio={takeRecording?.status === 'recording'}
        onQuit={leaveFollow}
        onSkip={skipCurrent}
        onRestartBar={restartCurrentBar}
        onFinish={() => finishRunRef.current()}
        onHear={hearCurrent}
      />
    );
  }

  const micOn = micStatus === 'on';
  const level = clamp((levelDb + 60) / 55, 0, 1);
  const bars = barCountForChart(chart);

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
          <Pill label={`${bars} BARS`} color={colors.muted} />
          <Pill label={`${chart.notes.length} NOTES`} color={colors.muted} />
          <Pill label={`${chart.tempo} BPM REF`} color={colors.muted} />
          <Pill label={`${lanes.length} STRINGS`} color={colors.muted} />
        </View>
        <Text style={styles.heroBody}>
          Follow mode listens as you play, waits on each note, and aligns your pitch to the
          tab. Accuracy and speed are reported separately, so slow and clean counts. Nothing
          leaves the device.
        </Text>
        {bestTake > 0 ? (
          <View style={styles.bestRow}>
            <AppIcon name="trophy" size={12} color={colors.gold} />
            <Text style={styles.bestText}>Personal best · {Math.round(bestTake)}</Text>
          </View>
        ) : null}
      </LinearGradient>

      <SectionHeader title="Riff library" note={`${library.length} riffs`} />
      <Card style={styles.card}>
        {library.map((entry: RiffLibraryItem, index) => {
          const item = entry.chart;
          const active = item.id === chart.id;
          const sourceLabel = entry.builtIn
            ? entry.overridden
              ? 'Bundled · edited'
              : 'Bundled'
            : 'Custom';
          return (
            <View
              key={item.id}
              style={[
                styles.libraryItem,
                index === library.length - 1 && styles.takeRowLast,
              ]}
            >
              <Pressable
                onPress={() => selectChart(item.id)}
                style={({ pressed }) => [styles.libraryRow, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={`Practice ${item.title}`}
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
                    {item.notes.length} notes · {item.tempo} BPM ref · {sourceLabel}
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
              </Pressable>
              <View style={styles.libraryActions}>
                {onOpenEditor ? (
                  <LibraryActionButton
                    label="Edit"
                    icon="edit"
                    onPress={() => onOpenEditor(item.id)}
                  />
                ) : null}
                <LibraryActionButton
                  label={exportingId === item.id ? 'Exporting…' : 'Export'}
                  icon="download"
                  onPress={() => exportRiff(item)}
                  disabled={exportingId !== null}
                />
                {entry.canReset ? (
                  <LibraryActionButton
                    label="Reset"
                    icon="rotate-ccw"
                    onPress={() => confirmResetRiff(item)}
                  />
                ) : null}
                {entry.canDelete ? (
                  <LibraryActionButton
                    label="Delete"
                    icon="trash"
                    danger
                    onPress={() => confirmDeleteRiff(item)}
                  />
                ) : null}
              </View>
            </View>
          );
        })}
        <View style={styles.libraryCreateRow}>
          {onOpenEditor ? (
            <GoldButton
              compact
              label="New riff"
              icon="plus"
              onPress={() => onOpenEditor()}
              style={{ flex: 1 }}
            />
          ) : null}
          <OutlineButton
            compact
            label="Import JSON"
            icon="upload"
            onPress={importRiff}
            style={{ flex: 1 }}
          />
        </View>
        <OutlineButton
          label="Record a riff from mic"
          icon="mic"
          onPress={startRecording}
          style={{ marginTop: 8 }}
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
            <Text style={styles.detectString} numberOfLines={1}>
              {chart.tuning}
            </Text>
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
          Compensates for Android audio input delay when measuring your playing pace. 60–100 ms
          is typical.
        </Text>
      </Card>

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
              <Text style={styles.modeTitle}>Follow mode</Text>
              <Pill
                label="ADAPTIVE"
                color={colors.teal}
                background={colors.tealSoft}
                border={colors.tealBorder}
              />
            </View>
            <Text style={styles.modeBody}>
              No count-in, timer, or falling notes. The tab waits on the current note, listens at
              your pace, jumps ahead when you skip, and keeps the cursor on a wrong pitch. Finish
              whenever you like; speed is measured only from the notes you play.
            </Text>
          </View>
        </View>
        <GoldButton
          label="Start Follow mode"
          icon="play"
          onPress={() => startFollow()}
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
          recentTakes.map((take, index) => {
            const isFollow = take.mode === 'follow';
            const speedText =
              isFollow && typeof take.averageBpm === 'number'
                ? `${Math.round(take.averageBpm)} BPM${
                    typeof take.speedPercent === 'number'
                      ? ` · ${Math.round(take.speedPercent)}% of chart`
                      : ''
                  }`
                : null;
            return (
              <View
                key={take.id}
                style={[styles.takeRow, index === recentTakes.length - 1 && styles.takeRowLast]}
              >
                <View style={styles.takeScore}>
                  <Text
                    style={[
                      styles.takeScoreText,
                      {
                        color: scoreColor(
                          isFollow ? take.pitchAccuracy : take.score,
                        ),
                      },
                    ]}
                  >
                    {Math.round(isFollow ? take.pitchAccuracy : take.score)}
                  </Text>
                </View>
                <View style={styles.takeCopy}>
                  <Text style={styles.takeTitle}>
                    {isFollow
                      ? `Follow · ${Math.round(take.pitchAccuracy)}% accuracy`
                      : `${take.mode === 'learn' ? 'Learn' : 'Perform'} · ${take.tempo} BPM`}
                  </Text>
                  <Text style={styles.takeMeta}>
                    {isFollow
                      ? `${speedText ?? 'Speed —'} · ${formatDate(take.createdAt, 'short')}`
                      : `${Math.round(take.pitchAccuracy)}% pitch${
                          take.timingAccuracy > 0
                            ? ` · ${Math.round(take.timingAccuracy)}% timing`
                            : ''
                        } · ${formatDate(take.createdAt, 'short')}`}
                  </Text>
                </View>
                <Pill
                  label={take.xpAwarded > 0 ? `+${take.xpAwarded} XP` : 'PRACTICE'}
                  color={take.xpAwarded > 0 ? colors.gold : colors.faint}
                  background={
                    take.xpAwarded > 0 ? colors.goldSoft : 'rgba(255,255,255,0.04)'
                  }
                  border={take.xpAwarded > 0 ? colors.goldBorder : colors.border}
                />
              </View>
            );
          })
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
          Follow practice XP is awarded once per chart per day (+15). Legacy Learn and Perform
          takes remain in your history. Takes feed your journal and quest evidence; they never
          certify a rank on their own.
        </Text>
      </View>
    </Screen>
  );
}

function TuneView({
  detected,
  levelDb,
  micStatus,
  micError,
  settings,
  openStringMidis,
  tuningLabel,
  updateSettings,
  onBack,
  onToggleMic,
}: {
  detected: TuneDetection | null;
  levelDb: number;
  micStatus: MicStatus;
  micError: string | null;
  settings: AppSettings | undefined;
  openStringMidis: number[];
  tuningLabel: string;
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
  const referenceMidi = openStringMidis[referenceString - 1] ?? 64;
  const positions = activeDetection
    ? activeStrings
        .map((string) => ({
          string,
          fret: fretForMidiOnString(string, activeDetection.midi, openStringMidis),
        }))
        .filter((position) => position.fret >= startFret && position.fret <= endFret)
    : [];
  const anyPlayable = activeDetection
    ? activeStrings.some((string) => {
        const fret = fretForMidiOnString(string, activeDetection.midi, openStringMidis);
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
          openStringMidis={openStringMidis}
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
            Reference tone for the first selected open string ({midiToNoteName(referenceMidi)}) in{' '}
            {tuningLabel}.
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
  openStringMidis,
  midi,
}: {
  startFret: number;
  endFret: number;
  selectedStrings: number[];
  openStringMidis: number[];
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
          const fret =
            midi === null
              ? null
              : fretForMidiOnString(string, midi, openStringMidis);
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

function LibraryActionButton({
  label,
  icon,
  onPress,
  danger = false,
  disabled = false,
}: {
  label: string;
  icon: string;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.libraryAction,
        danger && styles.libraryActionDanger,
        disabled && styles.libraryActionDisabled,
        pressed && !disabled && styles.pressed,
      ]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <AppIcon
        name={icon}
        size={11}
        color={danger ? colors.rose : colors.muted}
      />
      <Text
        style={[
          styles.libraryActionText,
          danger && styles.libraryActionTextDanger,
        ]}
      >
        {label}
      </Text>
    </Pressable>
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

function FollowTabStrip({
  chart,
  run,
  cursor,
}: {
  chart: RiffChart;
  run: RiffFollowRun;
  cursor: number;
}) {
  const total = chart.notes.length;
  const bpb = beatsPerBar(chart);
  const lastNoteBar =
    total > 0
      ? Math.floor(chart.notes[total - 1].startBeat / bpb)
      : 0;
  const totalBars = Math.max(
    1,
    Math.ceil(
      Math.max(chart.totalBeats, (lastNoteBar + 1) * bpb) / bpb,
    ),
  );
  const focusIndex = Math.min(cursor, Math.max(0, total - 1));
  const currentBar =
    total > 0 ? Math.floor(chart.notes[focusIndex].startBeat / bpb) : 0;
  const visibleBars = [currentBar, currentBar + 1].filter(
    (bar) => bar >= 0 && bar < totalBars,
  );
  const strings = useMemo(
    () => [...new Set(chart.notes.map((note) => note.string))].sort((a, b) => a - b),
    [chart.notes],
  );

  const cellNotes = new Map<string, { note: RiffNote; index: number }>();
  chart.notes.forEach((note, index) => {
    const bar = Math.floor(note.startBeat / bpb);
    if (!visibleBars.includes(bar)) return;
    const beat = Math.round(note.startBeat - bar * bpb);
    if (beat < 0 || beat >= bpb) return;
    cellNotes.set(`${bar}:${note.string}:${beat}`, { note, index });
  });

  if (!strings.length) return null;

  return (
    <View style={styles.followTab}>
      <View style={styles.followTabHeadRow}>
        <View style={styles.followTabLabelCell} />
        {visibleBars.map((bar) => (
          <View key={bar} style={styles.followTabBarHead}>
            <Text style={styles.followTabBarText}>
              BAR {bar + 1}
              {bar === currentBar ? ' · NOW' : ''}
            </Text>
          </View>
        ))}
      </View>
      {strings.map((string) => (
        <View key={string} style={styles.followTabStringRow}>
          <View style={styles.followTabLabelCell}>
            <Text
              style={[
                styles.followTabStringLabel,
                { color: LANE_COLORS[string] ?? colors.muted },
              ]}
            >
              {stringLabel(string)}
            </Text>
          </View>
          {visibleBars.map((bar) => (
            <View key={bar} style={styles.followTabBarCells}>
              {Array.from({ length: bpb }).map((_, beat) => {
                const cell = cellNotes.get(`${bar}:${string}:${beat}`);
                const noteResult = cell ? run.results[cell.index] : undefined;
                const isCurrent = cell?.index === cursor;
                const color = noteResult
                  ? followGradeColor(noteResult.grade)
                  : isCurrent
                    ? colors.gold2
                    : undefined;
                return (
                  <View
                    key={beat}
                    style={[
                      styles.followTabCell,
                      isCurrent && styles.followTabCellCurrent,
                      noteResult && color
                        ? {
                            backgroundColor: `${color}1f`,
                            borderColor: `${color}88`,
                          }
                        : null,
                    ]}
                  >
                    {cell ? (
                      <>
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.55}
                          style={[
                            styles.followTabFret,
                            isCurrent && styles.followTabFretCurrent,
                            noteResult && color ? { color } : null,
                          ]}
                        >
                          {slideLabel(cell.note)}
                        </Text>
                        {isCurrent ? <View style={styles.followTabDot} /> : null}
                      </>
                    ) : null}
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

function FollowView({
  chart,
  run,
  feedback,
  detected,
  levelDb,
  micStatus,
  micError,
  calibration,
  recordingAudio,
  onQuit,
  onSkip,
  onRestartBar,
  onFinish,
  onHear,
}: {
  chart: RiffChart;
  run: RiffFollowRun;
  feedback: FollowFeedbackView | null;
  detected: { midi: number; confidence: number } | null;
  levelDb: number;
  micStatus: MicStatus;
  micError: string | null;
  calibration: number;
  recordingAudio: boolean;
  onQuit: () => void;
  onSkip: () => void;
  onRestartBar: () => void;
  onFinish: () => void;
  onHear: () => void;
}) {
  const insets = useSafeAreaInsets();
  const total = chart.notes.length;
  const cursor = run.cursor;
  const currentNote = chart.notes[cursor];
  const bpb = beatsPerBar(chart);
  const currentBarNumber = currentNote
    ? Math.floor(currentNote.startBeat / bpb) + 1
    : null;
  const currentBeatNumber = currentNote
    ? Math.round(currentNote.startBeat) % bpb + 1
    : null;
  const live = liveFollowStats(run);
  const accuracy = total > 0 ? (live.hits / total) * 100 : 0;
  const speedSub =
    live.averageBpm !== null && chart.tempo > 0
      ? `${Math.round((live.averageBpm / chart.tempo) * 100)}% of ${chart.tempo} BPM ref`
      : 'plays after the first note';
  const level = clamp((levelDb + 60) / 55, 0, 1);
  const micOn = micStatus === 'on';
  const feedbackColor = feedback
    ? feedback.kind === 'hit'
      ? colors.teal
      : colors.rose
    : colors.faint;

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
            accessibilityLabel="Leave Follow mode"
            accessibilityRole="button"
          >
            <AppIcon name="x" size={17} color={colors.text} />
          </Pressable>
          <View style={styles.gameTitles}>
            <Text style={styles.gameTitle}>{chart.title}</Text>
            <Text style={styles.gameSub}>
              FOLLOW · {chart.tempo} BPM REFERENCE
            </Text>
            {recordingAudio ? (
              <View style={styles.followRecBadge}>
                <View style={styles.followRecDot} />
                <Text style={styles.followRecText}>REC AUDIO</Text>
              </View>
            ) : null}
          </View>
          <View style={styles.gameScore}>
            <Text style={styles.gameScoreValue}>
              {Math.min(cursor, total)}
              <Text style={styles.gameScoreTotal}>/{total}</Text>
            </Text>
            <Text style={styles.gameScoreLabel}>TAB</Text>
          </View>
        </View>

        <View style={styles.gameProgress}>
          <ProgressBar
            progress={total > 0 ? Math.min(cursor, total) / total : 0}
            color={colors.gold2}
            height={3}
          />
        </View>

        <View style={styles.followLiveStats}>
          <View style={styles.followLiveStat}>
            <Text style={styles.followLiveLabel}>ACCURACY</Text>
            <Text style={[styles.followLiveValue, { color: scoreColor(accuracy) }]}>
              {Math.round(accuracy)}%
            </Text>
            <Text style={styles.followLiveSub}>
              {live.hits} of {total} notes
            </Text>
          </View>
          <View style={styles.followLiveDivider} />
          <View style={styles.followLiveStat}>
            <Text style={styles.followLiveLabel}>SPEED</Text>
            <Text style={[styles.followLiveValue, { color: colors.teal }]}>
              {live.averageBpm !== null ? `${Math.round(live.averageBpm)} BPM` : '—'}
            </Text>
            <Text style={styles.followLiveSub}>{speedSub}</Text>
          </View>
        </View>

        <Card style={styles.followPrompt} accent={currentNote ? colors.gold : colors.teal}>
          <View style={styles.followPromptRow}>
            <View style={styles.followPromptCopy}>
              <Text style={styles.followPromptLabel}>
                {currentNote ? 'PLAY THIS NOTE' : 'ALL NOTES ACCOUNTED FOR'}
              </Text>
              <Text style={styles.followPromptNote}>
                {currentNote ? midiToNoteName(currentNote.midi) : 'Done'}
              </Text>
              <Text style={styles.followPromptSub}>
                {currentNote
                  ? `${stringLabel(currentNote.string)} string · fret ${slideLabel(currentNote)} · bar ${currentBarNumber}, beat ${currentBeatNumber}`
                  : 'Saving your take…'}
              </Text>
              {currentNote?.technique ? (
                <Text style={styles.followPromptTechnique}>
                  {currentNote.technique.toUpperCase()}
                </Text>
              ) : null}
            </View>
            <View
              style={[
                styles.followHeardBox,
                { borderColor: feedback ? `${feedbackColor}88` : colors.border },
              ]}
            >
              <Text style={styles.followHeardLabel}>
                {feedback
                  ? feedback.kind === 'hit'
                    ? 'MATCHED'
                    : 'WRONG PITCH'
                  : 'HEARD'}
              </Text>
              <Text
                style={[
                  styles.followHeardNote,
                  {
                    color: feedback
                      ? feedbackColor
                      : detected
                        ? colors.teal
                        : colors.faint,
                  },
                ]}
              >
                {feedback
                  ? midiToNoteName(feedback.heardMidi)
                  : detected
                    ? midiToNoteName(detected.midi)
                    : '—'}
              </Text>
            </View>
          </View>

          <View style={styles.followFeedbackRow}>
            <AppIcon
              name={feedback ? (feedback.kind === 'hit' ? 'check-circle' : 'alert-triangle') : 'mic'}
              size={12}
              color={feedbackColor}
            />
            <Text style={[styles.followFeedbackText, { color: feedbackColor }]}>
              {feedback
                ? feedback.kind === 'hit'
                  ? `Matched ${midiToNoteName(feedback.heardMidi)}${
                      feedback.skipped > 0 ? ` · skipped ${feedback.skipped} note${feedback.skipped === 1 ? '' : 's'}` : ''
                    }${feedback.localBpm !== undefined ? ` · ${Math.round(feedback.localBpm)} BPM` : ''}`
                  : `Heard ${midiToNoteName(feedback.heardMidi)} · expected ${midiToNoteName(feedback.expectedMidi)} — staying on this note`
                : currentNote
                  ? `Waiting on ${midiToNoteName(currentNote.midi)} — silence and pauses do nothing`
                  : 'Finishing take'}
            </Text>
          </View>
        </Card>

        <View style={styles.followActions}>
          <Pressable
            onPress={onHear}
            disabled={!currentNote}
            style={({ pressed }) => [
              styles.followAction,
              !currentNote && styles.followActionDisabled,
              pressed && styles.pressed,
            ]}
            accessibilityLabel="Hear the current note"
            accessibilityRole="button"
          >
            <AppIcon name="volume" size={14} color={colors.teal} />
            <Text style={[styles.followActionText, { color: colors.teal }]}>Hear</Text>
          </Pressable>
          <Pressable
            onPress={onSkip}
            disabled={!currentNote}
            style={({ pressed }) => [
              styles.followAction,
              !currentNote && styles.followActionDisabled,
              pressed && styles.pressed,
            ]}
            accessibilityLabel="Skip current note"
            accessibilityRole="button"
          >
            <AppIcon name="chevronRight" size={14} color={colors.muted} />
            <Text style={styles.followActionText}>Skip</Text>
          </Pressable>
          <Pressable
            onPress={onRestartBar}
            disabled={cursor === 0 || !currentNote}
            style={({ pressed }) => [
              styles.followAction,
              (cursor === 0 || !currentNote) && styles.followActionDisabled,
              pressed && styles.pressed,
            ]}
            accessibilityLabel="Restart current bar"
            accessibilityRole="button"
          >
            <AppIcon name="rotate-ccw" size={14} color={colors.gold} />
            <Text style={[styles.followActionText, { color: colors.gold }]}>Restart bar</Text>
          </Pressable>
          <Pressable
            onPress={onFinish}
            style={({ pressed }) => [
              styles.followAction,
              styles.followActionFinish,
              pressed && styles.pressed,
            ]}
            accessibilityLabel="Finish and review take"
            accessibilityRole="button"
          >
            <AppIcon name="check-circle" size={14} color={colors.gold2} />
            <Text style={[styles.followActionText, { color: colors.gold2 }]}>Finish</Text>
          </Pressable>
        </View>

        {!micOn ? (
          <View style={styles.followMicWarning}>
            <AppIcon name="mic-off" size={12} color={colors.rose} />
            <Text style={styles.followMicWarningText}>
              {micError ?? 'Microphone is not running. Your take is still open.'}
            </Text>
          </View>
        ) : null}

        <View style={styles.followTabHeaderRow}>
          <Text style={styles.followTabTitle}>TAB</Text>
          <Text style={styles.followTabNote}>
            {currentBarNumber ? `Bar ${currentBarNumber} · waits for you` : 'Finishing'}
          </Text>
          <View style={styles.followMicMeter}>
            {Array.from({ length: 8 }).map((_, index) => (
              <View
                key={index}
                style={[
                  styles.followMicMeterBar,
                  micOn && index / 8 < level && {
                    backgroundColor: index > 6 ? colors.rose : colors.teal,
                  },
                ]}
              />
            ))}
          </View>
        </View>

        <FollowTabStrip chart={chart} run={run} cursor={cursor} />

        <View style={styles.gameFooter}>
          <Text style={styles.gameFooterText}>
            No timer · pauses ignored · wrong pitches keep the same note
          </Text>
          <View style={styles.gameFooterDot} />
          <Text style={styles.gameFooterText}>cal {calibration} ms</Text>
        </View>
      </View>
    </View>
  );
}

function ResultsView({
  chart,
  summary,
  run,
  saved,
  recording,
  savingRecording,
  onSaveRecording,
  onDiscardRecording,
  onBack,
  onReplay,
  onReview,
}: {
  chart: RiffChart;
  summary: RiffFollowSummary;
  run: RiffFollowRun;
  saved: SavedTake | null;
  recording: TakeRecordingState | null;
  savingRecording: boolean;
  onSaveRecording: () => void;
  onDiscardRecording: () => void;
  onBack: () => void;
  onReplay: () => void;
  onReview: () => void;
}) {
  const accuracy = Math.round(summary.pitchAccuracy);
  const accuracyTint = scoreColor(summary.pitchAccuracy);
  const speedPercent = summary.speedPercent;
  const wrongAttempts: RiffFollowWrongAttempt[] =
    saved?.take.wrongAttempts ?? run.wrongAttempts;
  const bpb = beatsPerBar(chart);
  const resultFor = (index: number): RiffNoteResult | undefined =>
    run.results[index] ?? saved?.take.noteResults[index];

  const wrongByNote = new Map<number, RiffFollowWrongAttempt[]>();
  for (const attempt of wrongAttempts) {
    const list = wrongByNote.get(attempt.expectedIndex) ?? [];
    list.push(attempt);
    wrongByNote.set(attempt.expectedIndex, list);
  }

  const problems: Array<{
    index: number;
    note: RiffNote;
    result: RiffNoteResult | undefined;
    attempts: RiffFollowWrongAttempt[];
    hesitationMs: number;
  }> = [];
  chart.notes.forEach((note, index) => {
    const noteResult = resultFor(index);
    const attempts = wrongByNote.get(index) ?? [];
    const hesitationMs = noteResult?.hesitationMs ?? 0;
    if (noteResult?.grade !== 'hit' || attempts.length > 0 || hesitationMs > 0) {
      problems.push({ index, note, result: noteResult, attempts, hesitationMs });
    }
  });

  const notesByBar = new Map<
    number,
    Array<{ note: RiffNote; index: number; result: RiffNoteResult | undefined }>
  >();
  chart.notes.forEach((note, index) => {
    const bar = Math.floor(note.startBeat / bpb);
    const list = notesByBar.get(bar) ?? [];
    list.push({ note, index, result: resultFor(index) });
    notesByBar.set(bar, list);
  });

  return (
    <Screen bottomPadding={36}>
      <TopBar
        title="Follow complete"
        subtitle={`${chart.title} · ${chart.tempo} BPM reference`}
        onBack={onBack}
        right={
          <Pill
            label="FOLLOW"
            color={colors.gold}
            background={colors.goldSoft}
            border={colors.goldBorder}
          />
        }
      />

      <Card style={styles.resultHero} accent={accuracyTint}>
        <View style={styles.followResultRings}>
          <View style={styles.followResultRingBlock}>
            <ProgressRing
              progress={summary.pitchAccuracy / 100}
              size={126}
              strokeWidth={7}
              color={accuracyTint}
            >
              <Text style={[styles.followRingValue, { color: accuracyTint }]}>
                {accuracy}%
              </Text>
              <Text style={styles.followRingLabel}>ACCURACY</Text>
            </ProgressRing>
            <Text style={styles.followRingCaption}>
              {summary.notesHit} of {summary.notesTotal} notes matched
            </Text>
          </View>
          <View style={styles.followResultRingBlock}>
            {summary.averageBpm !== null ? (
              <ProgressRing
                progress={Math.min(1, (speedPercent ?? 0) / 100)}
                size={126}
                strokeWidth={7}
                color={colors.teal}
              >
                <Text style={[styles.followRingValue, { color: colors.teal }]}>
                  {Math.round(summary.averageBpm)}
                </Text>
                <Text style={styles.followRingLabel}>AVG BPM</Text>
              </ProgressRing>
            ) : (
              <View style={styles.followRingEmpty}>
                <Text style={[styles.followRingValue, { color: colors.faint }]}>—</Text>
                <Text style={styles.followRingLabel}>AVG BPM</Text>
              </View>
            )}
            <Text style={styles.followRingCaption}>
              {summary.averageBpm !== null
                ? `${Math.round(speedPercent ?? 0)}% of ${chart.tempo} BPM reference`
                : 'Play two notes to measure pace'}
            </Text>
          </View>
        </View>
        <Text style={styles.resultTitle}>
          {accuracyLabel(summary.pitchAccuracy, speedPercent)}
        </Text>
        <Text style={styles.resultSub}>
          Accuracy and speed are reported separately — slow clean playing still counts.
        </Text>
        <View style={styles.resultChips}>
          <Pill
            label={`${summary.notesHit} MATCHED`}
            color={colors.teal}
            background={colors.tealSoft}
            border={colors.tealBorder}
          />
          {summary.skipped > 0 ? (
            <Pill
              label={`${summary.skipped} SKIPPED`}
              color={colors.gold}
              background={colors.goldSoft}
              border={colors.goldBorder}
            />
          ) : null}
          {summary.missed > 0 ? (
            <Pill
              label={`${summary.missed} MISSED`}
              color={colors.rose}
              background={colors.roseSoft}
              border={colors.roseBorder}
            />
          ) : null}
          {summary.wrongAttempts > 0 ? (
            <Pill
              label={`${summary.wrongAttempts} WRONG PITCH${summary.wrongAttempts === 1 ? '' : 'ES'}`}
              color={colors.rose}
              background={colors.roseSoft}
              border={colors.roseBorder}
            />
          ) : null}
          {summary.hesitationCount > 0 ? (
            <Pill
              label={`${summary.hesitationCount} SLOW SPOT${summary.hesitationCount === 1 ? '' : 'S'}`}
              color={colors.gold}
              background={colors.goldSoft}
              border={colors.goldBorder}
            />
          ) : null}
        </View>
      </Card>

      <View style={styles.resultStats}>
        <ResultStat
          label="NOTES"
          value={`${summary.notesHit}/${summary.notesTotal}`}
          color={colors.teal}
        />
        <ResultStat
          label="WRONG TRIES"
          value={`${summary.wrongAttempts}`}
          color={summary.wrongAttempts > 0 ? colors.rose : colors.faint}
        />
        <ResultStat label="CLEAN STREAK" value={`${summary.streak}`} color={colors.violet} />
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
            Calibration {saved?.take.calibrationMs ?? 80} ms · {chart.tempo} BPM ref
          </Text>
          <Text style={styles.xpMeta}>
            {Math.round(summary.durationMs / 1000)}s take
          </Text>
        </View>
      </Card>

      <SectionHeader title="Take recording" note="Local WAV" />
      <Card style={styles.card}>
        <View style={styles.recordingBody}>
          {recording?.status === 'ready' && recording.uri ? (
            <>
              <View style={styles.recordingRow}>
                <IconBubble
                  icon="mic"
                  size={38}
                  iconSize={17}
                  color={colors.teal}
                  background={colors.tealSoft}
                  border={colors.tealBorder}
                />
                <View style={styles.recordingCopy}>
                  <Text style={styles.recordingTitle}>Follow take audio</Text>
                  <Text style={styles.recordingMeta}>
                    {formatRecordingDuration(recording.durationMs)} ·{' '}
                    {formatRecordingSize(recording.byteSize)} · WAV mono 44.1 kHz
                  </Text>
                </View>
              </View>
              <Text style={styles.recordingNote}>
                Save opens the Android share sheet — choose Files or Downloads to
                keep a local copy. This temporary file is removed when you leave
                Results. Audio is captured from the mic, including any reference
                tones.
              </Text>
              <View style={styles.recordingActions}>
                <GoldButton
                  label={savingRecording ? 'Opening share…' : 'Save recording'}
                  icon="download"
                  onPress={onSaveRecording}
                  disabled={savingRecording}
                  style={{ flex: 1 }}
                />
                <OutlineButton
                  label="Discard"
                  icon="trash"
                  danger
                  onPress={onDiscardRecording}
                  disabled={savingRecording}
                  style={{ flex: 1 }}
                />
              </View>
            </>
          ) : recording?.status === 'discarded' ? (
            <>
              <Text style={styles.recordingTitle}>Recording discarded</Text>
              <Text style={styles.recordingNote}>
                The temporary audio was deleted. The scored take above is still
                saved.
              </Text>
            </>
          ) : recording?.status === 'finalizing' ? (
            <>
              <Text style={styles.recordingTitle}>Finalizing recording…</Text>
              <Text style={styles.recordingNote}>
                Closing the WAV file. Save becomes available in a moment.
              </Text>
            </>
          ) : (
            <>
              <Text style={styles.recordingTitle}>No recording for this take</Text>
              <Text style={styles.recordingNote}>
                {recording?.message ??
                  'Audio recording was not available for this take. The scored take is still saved.'}
              </Text>
            </>
          )}
        </View>
      </Card>

      {problems.length ? (
        <>
          <SectionHeader title="Where to focus" note={`${problems.length} notes`} />
          <Card style={styles.card}>
            {problems.slice(0, 12).map((entry, index, shown) => {
              const noteResult = entry.result;
              const grade = noteResult?.grade ?? 'missed';
              const gradeColor = followGradeColor(grade);
              const heardNames = [...new Set(entry.attempts.map((attempt) => midiToNoteName(attempt.heardMidi)))];
              const heardText = heardNames.length
                ? `heard ${heardNames.join(', ')}`
                : grade === 'skipped'
                  ? 'skipped'
                  : 'not played';
              const bar = Math.floor(entry.note.startBeat / bpb) + 1;
              return (
                <View
                  key={entry.index}
                  style={[
                    styles.problemRow,
                    index === shown.length - 1 && styles.takeRowLast,
                  ]}
                >
                  <View style={styles.problemNote}>
                    <Text style={styles.problemNoteName}>
                      {midiToNoteName(entry.note.midi)}
                    </Text>
                    <Text style={styles.problemNoteMeta}>
                      Bar {bar} · {stringLabel(entry.note.string)} fret {slideLabel(entry.note)} · {heardText}
                    </Text>
                    {entry.hesitationMs > 0 ? (
                      <Text style={styles.followProblemSlow}>
                        +{Math.round(entry.hesitationMs)} ms slower than recent pace
                      </Text>
                    ) : null}
                  </View>
                  <View style={styles.followProblemPills}>
                    {grade !== 'hit' ? (
                      <Pill
                        label={followGradeLabel(grade)}
                        color={gradeColor}
                        background={`${gradeColor}18`}
                        border={`${gradeColor}44`}
                      />
                    ) : null}
                    {entry.attempts.length > 0 ? (
                      <Pill
                        label={
                          grade === 'hit'
                            ? `HIT AFTER ${entry.attempts.length} WRONG`
                            : `${entry.attempts.length} WRONG`
                        }
                        color={colors.rose}
                        background={colors.roseSoft}
                        border={colors.roseBorder}
                      />
                    ) : null}
                  </View>
                </View>
              );
            })}
            {problems.length > 12 ? (
              <Text style={styles.followMoreNote}>
                Showing 12 of {problems.length} notes to revisit.
              </Text>
            ) : null}
          </Card>
        </>
      ) : (
        <View style={styles.cleanCard}>
          <AppIcon name="sparkles" size={18} color={colors.teal} />
          <Text style={styles.cleanText}>
            Every note matched on the first try. Play it again at a steadier or quicker pace.
          </Text>
        </View>
      )}

      <SectionHeader title="Bar-by-bar tab review" note={`${chart.notes.length} notes`} />
      <Card style={styles.card}>
        <View style={styles.reviewLegend}>
          {[
            { label: 'Matched', color: colors.teal },
            { label: 'Skipped', color: colors.gold },
            { label: 'Missed', color: colors.rose },
          ].map((item) => (
            <View key={item.label} style={styles.reviewLegendItem}>
              <View style={[styles.reviewLegendDot, { backgroundColor: item.color }]} />
              <Text style={styles.reviewLegendText}>{item.label}</Text>
            </View>
          ))}
        </View>
        {summary.bars
          .filter((bar) => bar.notesTotal > 0)
          .map((bar, barIndex, bars) => {
            const barNotes = notesByBar.get(bar.bar - 1) ?? [];
            const barSlow =
              bar.averageBpm !== null &&
              summary.averageBpm !== null &&
              bar.averageBpm < summary.averageBpm * 0.8;
            const barColor = bar.accuracy >= 85 ? colors.teal : bar.accuracy >= 50 ? colors.gold : colors.rose;
            return (
              <View
                key={bar.bar}
                style={[
                  styles.reviewBarRow,
                  barIndex === bars.length - 1 && styles.takeRowLast,
                ]}
              >
                <View style={styles.reviewBarHead}>
                  <Text style={styles.reviewBarTitle}>Bar {bar.bar}</Text>
                  <Text
                    style={[
                      styles.reviewBarBpm,
                      { color: barSlow ? colors.gold : colors.teal },
                    ]}
                  >
                    {bar.averageBpm !== null
                      ? `${Math.round(bar.averageBpm)} BPM`
                      : '— BPM'}
                  </Text>
                  <Text style={[styles.reviewBarMeta, { color: barColor }]}>
                    {bar.hits}/{bar.notesTotal} matched
                  </Text>
                  {bar.hesitationCount > 0 ? (
                    <Text style={styles.reviewBarSlow}>
                      {bar.hesitationCount} slow spot{bar.hesitationCount === 1 ? '' : 's'}
                    </Text>
                  ) : null}
                  {bar.wrongAttempts > 0 ? (
                    <Text style={styles.reviewBarWrong}>
                      {bar.wrongAttempts} wrong pitch{bar.wrongAttempts === 1 ? '' : 'es'}
                    </Text>
                  ) : null}
                </View>
                <View style={styles.reviewCells}>
                  {barNotes.map((entry) => {
                    const grade = entry.result?.grade ?? 'missed';
                    const cellColor = followGradeColor(grade);
                    const hasWrong = (wrongByNote.get(entry.index)?.length ?? 0) > 0;
                    return (
                      <View
                        key={entry.index}
                        style={[
                          styles.reviewCell,
                          {
                            borderColor: hasWrong ? colors.rose : `${cellColor}66`,
                            backgroundColor: `${cellColor}1c`,
                          },
                        ]}
                        accessibilityLabel={`${stringLabel(entry.note.string)} fret ${slideLabel(entry.note)}, ${followGradeLabel(grade)}`}
                      >
                        <Text style={[styles.reviewCellString, { color: cellColor }]}>
                          {stringLabel(entry.note.string)}
                        </Text>
                        <Text style={styles.reviewCellFret}>{slideLabel(entry.note)}</Text>
                        {hasWrong ? <View style={styles.reviewWrongDot} /> : null}
                      </View>
                    );
                  })}
                </View>
              </View>
            );
          })}
        <Text style={styles.followReviewNote}>
          Each cell is a tab note: string letter on top, fret below. Tap Play again to retry the
          same chart. Slow bars are highlighted in gold.
        </Text>
      </Card>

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
  libraryItem: {
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.07)',
  },
  libraryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  libraryActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  libraryAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.03)',
  },
  libraryActionDanger: {
    borderColor: colors.roseBorder,
    backgroundColor: colors.roseSoft,
  },
  libraryActionDisabled: {
    opacity: 0.45,
  },
  libraryActionText: {
    fontFamily: fonts.semibold,
    fontSize: 8.5,
    color: colors.muted,
  },
  libraryActionTextDanger: {
    color: colors.rose,
  },
  libraryCreateRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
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
  recordingBody: {
    padding: 14,
    gap: 10,
  },
  recordingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  recordingCopy: {
    flex: 1,
    minWidth: 0,
  },
  recordingTitle: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.text,
  },
  recordingMeta: {
    fontFamily: fonts.regular,
    fontSize: 9,
    color: colors.faint,
    marginTop: 2,
  },
  recordingNote: {
    fontFamily: fonts.regular,
    fontSize: 9.5,
    lineHeight: 14,
    color: colors.muted,
  },
  recordingActions: {
    flexDirection: 'row',
    gap: 8,
  },

  followTab: {
    marginTop: 8,
    padding: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(6,9,14,0.72)',
  },
  followTabHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  followTabLabelCell: {
    width: 20,
    alignItems: 'center',
  },
  followTabBarHead: {
    flex: 1,
    alignItems: 'center',
  },
  followTabBarText: {
    fontFamily: fonts.semibold,
    fontSize: 6.5,
    letterSpacing: 1.2,
    color: colors.faint,
  },
  followTabStringRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  followTabStringLabel: {
    fontFamily: fonts.semibold,
    fontSize: 9,
  },
  followTabBarCells: {
    flex: 1,
    flexDirection: 'row',
    gap: 3,
    marginLeft: 2,
  },
  followTabCell: {
    flex: 1,
    height: 34,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.025)',
  },
  followTabCellCurrent: {
    borderColor: colors.gold2,
    backgroundColor: colors.goldSoft,
  },
  followTabFret: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.muted,
  },
  followTabFretCurrent: {
    color: colors.gold2,
  },
  followTabDot: {
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.gold2,
    marginTop: 1,
  },
  followLiveStats: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    padding: 10,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.025)',
  },
  followLiveStat: {
    flex: 1,
    alignItems: 'center',
  },
  followLiveDivider: {
    width: 1,
    height: 30,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  followLiveLabel: {
    fontFamily: fonts.semibold,
    fontSize: 6.5,
    letterSpacing: 1.2,
    color: colors.faint,
  },
  followLiveValue: {
    fontFamily: fonts.displayBold,
    fontSize: 20,
    letterSpacing: -0.5,
    marginTop: 1,
  },
  followLiveSub: {
    fontFamily: fonts.regular,
    fontSize: 7.5,
    color: colors.faint,
    marginTop: 1,
  },
  followPrompt: {
    padding: 12,
    marginTop: 10,
  },
  followPromptRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  followPromptCopy: {
    flex: 1,
    minWidth: 0,
  },
  followPromptLabel: {
    fontFamily: fonts.semibold,
    fontSize: 6.5,
    letterSpacing: 1.4,
    color: colors.gold,
  },
  followPromptNote: {
    fontFamily: fonts.displayBold,
    fontSize: 36,
    lineHeight: 40,
    letterSpacing: -1,
    color: colors.text,
    marginTop: 1,
  },
  followPromptSub: {
    fontFamily: fonts.regular,
    fontSize: 9,
    color: colors.muted,
    marginTop: 1,
  },
  followPromptTechnique: {
    fontFamily: fonts.semibold,
    fontSize: 7,
    letterSpacing: 1.3,
    color: colors.gold,
    marginTop: 3,
  },
  followHeardBox: {
    minWidth: 78,
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: 'rgba(255,255,255,0.025)',
  },
  followHeardLabel: {
    fontFamily: fonts.semibold,
    fontSize: 6,
    letterSpacing: 1.1,
    color: colors.faint,
    textAlign: 'center',
  },
  followHeardNote: {
    fontFamily: fonts.displayBold,
    fontSize: 22,
    lineHeight: 24,
    marginTop: 2,
  },
  followFeedbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 9,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.07)',
  },
  followFeedbackText: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 8.5,
    lineHeight: 12.5,
    color: colors.muted,
  },
  followActions: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 10,
  },
  followAction: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: 'rgba(255,255,255,0.035)',
    paddingHorizontal: 4,
  },
  followActionDisabled: {
    opacity: 0.35,
  },
  followActionFinish: {
    borderColor: colors.goldBorder,
    backgroundColor: colors.goldSoft,
  },
  followActionText: {
    fontFamily: fonts.semibold,
    fontSize: 8.5,
    color: colors.muted,
  },
  followRecBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 3,
  },
  followRecDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.rose,
  },
  followRecText: {
    fontFamily: fonts.semibold,
    fontSize: 7.5,
    letterSpacing: 1.2,
    color: colors.rose,
  },
  followMicWarning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
    padding: 8,
    borderRadius: 9,
    backgroundColor: 'rgba(60,12,22,0.92)',
    borderWidth: 1,
    borderColor: colors.roseBorder,
  },
  followMicWarningText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 8.5,
    color: colors.rose,
  },
  followTabHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingHorizontal: 2,
  },
  followTabTitle: {
    fontFamily: fonts.semibold,
    fontSize: 7,
    letterSpacing: 1.4,
    color: colors.faint,
  },
  followTabNote: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 8,
    color: colors.muted,
  },
  followMicMeter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  followMicMeterBar: {
    width: 4,
    height: 6,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.09)',
  },
  followResultRings: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 16,
    width: '100%',
  },
  followResultRingBlock: {
    flex: 1,
    alignItems: 'center',
  },
  followRingValue: {
    fontFamily: fonts.displayBold,
    fontSize: 30,
    letterSpacing: -0.8,
  },
  followRingLabel: {
    fontFamily: fonts.semibold,
    fontSize: 6.5,
    letterSpacing: 1.2,
    color: colors.faint,
    marginTop: 1,
  },
  followRingCaption: {
    fontFamily: fonts.regular,
    fontSize: 8,
    lineHeight: 11.5,
    color: colors.muted,
    textAlign: 'center',
    marginTop: 7,
    minHeight: 24,
  },
  followRingEmpty: {
    width: 126,
    height: 126,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 63,
    borderWidth: 7,
    borderColor: 'rgba(255,255,255,0.07)',
  },
  followProblemSlow: {
    fontFamily: fonts.medium,
    fontSize: 7.5,
    color: colors.gold,
    marginTop: 2,
  },
  followProblemPills: {
    alignItems: 'flex-end',
    gap: 4,
  },
  followMoreNote: {
    fontFamily: fonts.regular,
    fontSize: 8,
    color: colors.faint,
    marginTop: 10,
    textAlign: 'center',
  },
  reviewLegend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 10,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.07)',
  },
  reviewLegendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  reviewLegendDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  reviewLegendText: {
    fontFamily: fonts.medium,
    fontSize: 7.5,
    color: colors.muted,
  },
  reviewBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.07)',
  },
  reviewBarHead: {
    width: 84,
  },
  reviewBarTitle: {
    fontFamily: fonts.semibold,
    fontSize: 9.5,
    color: colors.text,
  },
  reviewBarBpm: {
    fontFamily: fonts.displayBold,
    fontSize: 14,
    letterSpacing: -0.3,
    marginTop: 1,
  },
  reviewBarMeta: {
    fontFamily: fonts.regular,
    fontSize: 7.5,
    color: colors.faint,
    marginTop: 1,
  },
  reviewBarSlow: {
    fontFamily: fonts.medium,
    fontSize: 7,
    color: colors.gold,
    marginTop: 1,
  },
  reviewBarWrong: {
    fontFamily: fonts.medium,
    fontSize: 7,
    color: colors.rose,
    marginTop: 1,
  },
  reviewCells: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 4,
  },
  reviewCell: {
    width: 42,
    height: 38,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  reviewCellString: {
    fontFamily: fonts.semibold,
    fontSize: 7,
  },
  reviewCellFret: {
    fontFamily: fonts.semibold,
    fontSize: 10,
    color: colors.text,
    marginTop: 0,
  },
  reviewWrongDot: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.rose,
  },
  followReviewNote: {
    fontFamily: fonts.regular,
    fontSize: 8,
    lineHeight: 12,
    color: colors.faint,
    marginTop: 10,
  },

  pressed: {
    opacity: 0.65,
  },
});
