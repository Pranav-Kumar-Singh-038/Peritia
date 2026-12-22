import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  Alert,
  BackHandler,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AppIcon } from '../components/AppIcon';
import {
  Card,
  ChoiceChips,
  GoldButton,
  OutlineButton,
  Pill,
  Screen,
  SectionHeader,
  TextField,
  TopBar,
} from '../components/ui';
import {
  STANDARD_TUNING_LABEL,
  STRING_LABELS,
  TUNING_PRESETS,
  type RiffTuningPreset,
} from '../data/riffCharts';
import {
  beatsPerBar,
  midiForFret,
  midiToNoteName,
  openStringMidisForChart,
} from '../logic/riff';
import {
  RIFF_MAX_FRET,
  RIFF_MIN_FRET,
  barBeatForStartBeat,
  buildRiffLibrary,
  nextFreeBeatInBar,
  startBeatForBarBeat,
  validateRiffChart,
  type RiffChartValidation,
} from '../logic/riffLibrary';
import { useApp } from '../state/AppState';
import { makeId } from '../state/factory';
import { colors, fonts, radii } from '../theme';
import type { RiffChart, RiffNote, RiffTechnique } from '../types';
import { clamp } from '../utils/format';

let editorNoteKeyCounter = 0;

function nextEditorNoteKey(): string {
  editorNoteKeyCounter += 1;
  return `editor-note-${editorNoteKeyCounter}`;
}

interface EditableNote {
  key: string;
  bar: string;
  beat: string;
  duration: string;
  string: number;
  fret: string;
  technique: RiffTechnique | null;
  slideFrom: string;
  slideTo: string;
}

const TECHNIQUE_OPTIONS: Array<{ key: RiffTechnique | 'none'; label: string }> = [
  { key: 'none', label: 'None' },
  { key: 'slide', label: 'Slide' },
  { key: 'legato', label: 'Legato' },
  { key: 'bend', label: 'Bend' },
];

const DIFFICULTY_OPTIONS: Array<{
  key: RiffChart['difficulty'];
  label: string;
  color?: string;
}> = [
  { key: 'easy', label: 'Easy', color: colors.teal },
  { key: 'medium', label: 'Medium', color: colors.gold },
  { key: 'hard', label: 'Hard', color: colors.rose },
];

const DENOMINATORS = [1, 2, 4, 8, 16];
const STRING_NUMBERS = [1, 2, 3, 4, 5, 6];
const MAX_TOTAL_BARS = 512;

function formatNumber(value: number): string {
  const rounded = Math.round(value * 1000) / 1000;
  return String(rounded);
}

function parseNumberInput(value: string): number | null {
  const trimmed = value.trim().replace(',', '.');
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function draftFromNote(note: RiffNote, bpb: number): EditableNote {
  const { bar, beat } = barBeatForStartBeat(note.startBeat, bpb);
  return {
    key: nextEditorNoteKey(),
    bar: formatNumber(bar),
    beat: formatNumber(beat),
    duration: formatNumber(note.durationBeats),
    string: note.string,
    fret: String(note.fret),
    technique: note.technique ?? null,
    slideFrom:
      note.technique === 'slide' && typeof note.slideFrom === 'number'
        ? String(note.slideFrom)
        : '',
    slideTo:
      note.technique === 'slide' && typeof note.slideTo === 'number'
        ? String(note.slideTo)
        : '',
  };
}

function sameTuning(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function RiffChartEditorScreen({
  chartId,
  onBack,
}: {
  chartId?: string;
  onBack: () => void;
}) {
  const { state, saveRiffChart, showToast } = useApp();
  const library = useMemo(
    () => buildRiffLibrary(state?.customRiffs),
    [state?.customRiffs],
  );
  const existingItem = useMemo(
    () => (chartId ? library.find((item) => item.chart.id === chartId) : undefined),
    [chartId, library],
  );
  const existing = existingItem?.chart;
  const initialBpb = existing ? beatsPerBar(existing) : 4;
  const initialBars = existing
    ? Math.max(1, Math.ceil(existing.totalBeats / initialBpb))
    : 4;

  const [newChartId] = useState(() => makeId('riff'));
  const resolvedChartId = existing?.id ?? newChartId;
  const [title, setTitle] = useState(() => existing?.title ?? '');
  const [artist, setArtist] = useState(() => existing?.artist ?? '');
  const [source, setSource] = useState(
    () => existing?.source ?? 'In-app chart editor',
  );
  const [tuningLabel, setTuningLabel] = useState(
    () => existing?.tuning ?? STANDARD_TUNING_LABEL,
  );
  const [openStringMidis, setOpenStringMidis] = useState<number[]>(() =>
    existing
      ? openStringMidisForChart(existing)
      : [...TUNING_PRESETS[0].openStringMidis],
  );
  const [tempoText, setTempoText] = useState(() =>
    String(existing?.tempo ?? 100),
  );
  const [timeSigNumeratorText, setTimeSigNumeratorText] = useState(() =>
    String(existing?.timeSignature?.[0] ?? 4),
  );
  const [timeSigDenominator, setTimeSigDenominator] = useState(
    () => existing?.timeSignature?.[1] ?? 4,
  );
  const [difficulty, setDifficulty] = useState<RiffChart['difficulty']>(
    () => existing?.difficulty ?? 'easy',
  );
  const [totalBarsText, setTotalBarsText] = useState(() => String(initialBars));
  const [barFilter, setBarFilter] = useState(1);
  const [notes, setNotes] = useState<EditableNote[]>(() =>
    existing ? existing.notes.map((note) => draftFromNote(note, initialBpb)) : [],
  );
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  const parsedNumerator = parseNumberInput(timeSigNumeratorText);
  const editorBpb =
    parsedNumerator !== null &&
    Number.isInteger(parsedNumerator) &&
    parsedNumerator >= 1 &&
    parsedNumerator <= 16
      ? parsedNumerator
      : 4;
  const parsedTotalBars = parseNumberInput(totalBarsText);
  const editorTotalBars =
    parsedTotalBars !== null &&
    Number.isInteger(parsedTotalBars) &&
    parsedTotalBars >= 1 &&
    parsedTotalBars <= MAX_TOTAL_BARS
      ? parsedTotalBars
      : 1;

  const markEdited = () => {
    setDirty(true);
    setErrors([]);
  };

  useEffect(() => {
    if (barFilter > editorTotalBars) setBarFilter(editorTotalBars);
  }, [barFilter, editorTotalBars]);

  const barNotes = useMemo(
    () =>
      notes.filter((note) => {
        const parsedBar = parseNumberInput(note.bar);
        // Keep notes with incomplete or out-of-range bar values visible so they
        // can be corrected instead of disappearing behind the bar filter.
        if (
          parsedBar === null ||
          !Number.isInteger(parsedBar) ||
          parsedBar < 1 ||
          parsedBar > editorTotalBars
        ) {
          return true;
        }
        return parsedBar === barFilter;
      }),
    [barFilter, editorTotalBars, notes],
  );

  const handleBack = useCallback(() => {
    if (!dirty) {
      onBack();
      return;
    }
    Alert.alert(
      'Discard changes?',
      'Your edits to this riff have not been saved.',
      [
        { text: 'Keep editing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: onBack },
      ],
    );
  }, [dirty, onBack]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      handleBack();
      return true;
    });
    return () => subscription.remove();
  }, [handleBack]);

  const selectTuningPreset = (preset: RiffTuningPreset) => {
    markEdited();
    setTuningLabel(preset.label);
    setOpenStringMidis([...preset.openStringMidis]);
  };

  const changeTuningLabel = (value: string) => {
    markEdited();
    setTuningLabel(value);
    const trimmed = value.trim().toLowerCase();
    const preset = TUNING_PRESETS.find(
      (option) => option.label.trim().toLowerCase() === trimmed,
    );
    if (preset) setOpenStringMidis([...preset.openStringMidis]);
  };

  const changeTotalBars = (value: string) => {
    markEdited();
    setTotalBarsText(value);
    const parsed = parseNumberInput(value);
    if (
      parsed !== null &&
      Number.isInteger(parsed) &&
      parsed >= 1 &&
      parsed <= MAX_TOTAL_BARS &&
      barFilter > parsed
    ) {
      setBarFilter(parsed);
    }
  };

  const changeBarFilter = (next: number) => {
    setBarFilter(clamp(next, 1, editorTotalBars));
  };

  const addNote = () => {
    markEdited();
    const bar = clamp(barFilter, 1, editorTotalBars);
    setNotes((previous) => {
      const pseudoNotes = previous.map((note) => {
        const barNumber = parseNumberInput(note.bar);
        const beatNumber = parseNumberInput(note.beat);
        return {
          startBeat:
            barNumber !== null && beatNumber !== null
              ? startBeatForBarBeat(barNumber, beatNumber, editorBpb)
              : 0,
        };
      });
      const nextStart = nextFreeBeatInBar(pseudoNotes, bar, editorBpb);
      const { bar: nextBar, beat } = barBeatForStartBeat(nextStart, editorBpb);
      const nextNote: EditableNote = {
        key: nextEditorNoteKey(),
        bar: String(nextBar),
        beat: formatNumber(beat),
        duration: '1',
        string: 1,
        fret: '0',
        technique: null,
        slideFrom: '',
        slideTo: '',
      };
      return [...previous, nextNote];
    });
  };

  const updateNote = (key: string, patch: Partial<EditableNote>) => {
    markEdited();
    setNotes((previous) =>
      previous.map((note) => (note.key === key ? { ...note, ...patch } : note)),
    );
  };

  const setNoteTechnique = (key: string, technique: RiffTechnique | null) => {
    updateNote(
      key,
      technique === 'slide'
        ? { technique }
        : { technique, slideFrom: '', slideTo: '' },
    );
  };

  const deleteNote = (key: string) => {
    markEdited();
    setNotes((previous) => previous.filter((note) => note.key !== key));
  };

  const buildValidation = (): RiffChartValidation => {
    const priorErrors: string[] = [];
    const trimmedTitle = title.trim();
    if (!trimmedTitle) priorErrors.push('Title is required.');
    else if (trimmedTitle.length > 80) {
      priorErrors.push('Title must be 80 characters or fewer.');
    }

    const tempoNumber = parseNumberInput(tempoText);
    if (tempoNumber === null) {
      priorErrors.push('Tempo must be a number between 30 and 200 BPM.');
    }

    const numerator = parseNumberInput(timeSigNumeratorText);
    if (
      numerator === null ||
      !Number.isInteger(numerator) ||
      numerator < 1 ||
      numerator > 16
    ) {
      priorErrors.push(
        'Time signature numerator must be a whole number between 1 and 16.',
      );
    }
    if (!DENOMINATORS.includes(timeSigDenominator)) {
      priorErrors.push('Time signature denominator must be 2, 4, 8, or 16.');
    }

    const barsNumber = parseNumberInput(totalBarsText);
    if (
      barsNumber === null ||
      !Number.isInteger(barsNumber) ||
      barsNumber < 1 ||
      barsNumber > MAX_TOTAL_BARS
    ) {
      priorErrors.push(`Total bars must be a whole number from 1 to ${MAX_TOTAL_BARS}.`);
    }
    const bars = Math.max(1, Math.floor(barsNumber ?? editorTotalBars));

    const bpb =
      numerator !== null &&
      Number.isInteger(numerator) &&
      numerator >= 1 &&
      numerator <= 16
        ? numerator
        : editorBpb;

    const parsedNotes: Array<{ note: RiffNote; order: number }> = [];
    notes.forEach((draft, index) => {
      const label = `Note ${index + 1}`;
      const bar = parseNumberInput(draft.bar);
      if (bar === null || !Number.isInteger(bar) || bar < 1) {
        priorErrors.push(`${label}: bar must be a whole number of 1 or more.`);
        return;
      }
      if (bar > bars) {
        priorErrors.push(
          `${label}: bar ${bar} is beyond the chart's ${bars} bars. Increase Total bars or move the note.`,
        );
        return;
      }
      const beat = parseNumberInput(draft.beat);
      if (beat === null || beat < 1) {
        priorErrors.push(`${label}: beat must be 1 or more.`);
        return;
      }
      const duration = parseNumberInput(draft.duration);
      if (duration === null || duration <= 0) {
        priorErrors.push(`${label}: duration must be greater than 0 beats.`);
        return;
      }
      const fret = parseNumberInput(draft.fret);
      if (
        fret === null ||
        !Number.isInteger(fret) ||
        fret < RIFF_MIN_FRET ||
        fret > RIFF_MAX_FRET
      ) {
        priorErrors.push(
          `${label}: fret must be a whole number from ${RIFF_MIN_FRET} to ${RIFF_MAX_FRET}.`,
        );
        return;
      }

      let slideFrom: number | undefined;
      if (draft.technique === 'slide' && draft.slideFrom.trim()) {
        const parsed = parseNumberInput(draft.slideFrom);
        if (
          parsed === null ||
          !Number.isInteger(parsed) ||
          parsed < RIFF_MIN_FRET ||
          parsed > RIFF_MAX_FRET
        ) {
          priorErrors.push(
            `${label}: slide from must be a fret from ${RIFF_MIN_FRET} to ${RIFF_MAX_FRET} or blank.`,
          );
          return;
        }
        slideFrom = parsed;
      }
      let slideTo: number | undefined;
      if (draft.technique === 'slide' && draft.slideTo.trim()) {
        const parsed = parseNumberInput(draft.slideTo);
        if (
          parsed === null ||
          !Number.isInteger(parsed) ||
          parsed < RIFF_MIN_FRET ||
          parsed > RIFF_MAX_FRET
        ) {
          priorErrors.push(
            `${label}: slide to must be a fret from ${RIFF_MIN_FRET} to ${RIFF_MAX_FRET} or blank.`,
          );
          return;
        }
        slideTo = parsed;
      }

      const note: RiffNote = {
        startBeat: startBeatForBarBeat(bar, beat, bpb),
        durationBeats: duration,
        midi: midiForFret(draft.string, fret, openStringMidis),
        string: draft.string,
        fret,
      };
      if (draft.technique) {
        note.technique = draft.technique;
        if (draft.technique === 'slide') {
          if (slideFrom !== undefined) note.slideFrom = slideFrom;
          if (slideTo !== undefined) note.slideTo = slideTo;
        }
      }
      parsedNotes.push({ note, order: index });
    });

    if (priorErrors.length) {
      return { ok: false, chart: null, errors: priorErrors };
    }

    parsedNotes.sort(
      (a, b) => a.note.startBeat - b.note.startBeat || a.order - b.order,
    );
    const candidate: RiffChart = {
      id: resolvedChartId,
      title: trimmedTitle,
      artist: artist.trim() || 'Unknown',
      source: source.trim(),
      tuning: tuningLabel.trim() || STANDARD_TUNING_LABEL,
      tempo: tempoNumber ?? 100,
      timeSignature: [bpb, timeSigDenominator],
      difficulty,
      openStringMidis: [...openStringMidis],
      notes: parsedNotes.map((entry) => entry.note),
      totalBeats: bars * bpb,
      ...(existing?.createdAt ? { createdAt: existing.createdAt } : {}),
    };
    return validateRiffChart(candidate, {
      id: resolvedChartId,
      custom: !existingItem?.builtIn,
      ...(existing?.createdAt ? { createdAt: existing.createdAt } : {}),
    });
  };

  const handleSave = () => {
    const validation = buildValidation();
    if (!validation.ok) {
      setErrors(validation.errors);
      showToast(validation.errors[0] ?? 'Check the riff details.', 'danger');
      return;
    }
    if (!saveRiffChart(validation.chart)) {
      setErrors(['The riff could not be saved. Check the fields and try again.']);
      return;
    }
    setDirty(false);
    onBack();
  };

  const active = existingItem?.builtIn ? 'Bundled override' : existing ? 'Custom riff' : 'New riff';
  const saveLabel = existingItem?.builtIn
    ? 'Save bundled override'
    : existing
      ? 'Save changes'
      : 'Save riff to library';

  return (
    <Screen bottomPadding={40}>
      <TopBar
        title={existing ? 'Edit riff' : 'New riff'}
        subtitle={
          existingItem?.builtIn
            ? 'Saves a local override on this device'
            : 'Full TAB and metadata editor'
        }
        onBack={handleBack}
        right={
          <Pill
            label={active.toUpperCase()}
            color={existingItem?.builtIn ? colors.gold : colors.teal}
            background={existingItem?.builtIn ? colors.goldSoft : colors.tealSoft}
            border={existingItem?.builtIn ? colors.goldBorder : colors.tealBorder}
          />
        }
      />

      {existingItem?.builtIn ? (
        <Card style={styles.overrideCard} accent={colors.gold}>
          <View style={styles.overrideRow}>
            <AppIcon name="info" size={14} color={colors.gold} />
            <Text style={styles.overrideText}>
              Editing a bundled riff saves a local override. The original bundled chart stays
              untouched and can be restored later with Reset in the Riff Trainer library.
            </Text>
          </View>
        </Card>
      ) : null}

      <SectionHeader title="Metadata" note="Title, source, meter" />
      <Card style={styles.card}>
        <TextField
          label="Title"
          value={title}
          onChangeText={(value) => {
            markEdited();
            setTitle(value);
          }}
          placeholder="Riff title"
          maxLength={80}
        />
        <TextField
          label="Artist"
          value={artist}
          onChangeText={(value) => {
            markEdited();
            setArtist(value);
          }}
          placeholder="Artist or composer"
          maxLength={120}
          style={styles.fieldGap}
        />
        <TextField
          label="Source"
          value={source}
          onChangeText={(value) => {
            markEdited();
            setSource(value);
          }}
          placeholder="Where this transcription came from"
          maxLength={120}
          style={styles.fieldGap}
        />
        <View style={styles.metaRow}>
          <TextField
            label="Tempo (BPM)"
            value={tempoText}
            onChangeText={(value) => {
              markEdited();
              setTempoText(value);
            }}
            keyboardType="numeric"
            placeholder="100"
            style={styles.metaField}
          />
          <TextField
            label="Total bars"
            value={totalBarsText}
            onChangeText={changeTotalBars}
            keyboardType="numeric"
            placeholder="4"
            style={styles.metaField}
          />
        </View>
        <View style={styles.timeSigRow}>
          <TextField
            label="Time signature"
            value={timeSigNumeratorText}
            onChangeText={(value) => {
              markEdited();
              setTimeSigNumeratorText(value);
            }}
            keyboardType="numeric"
            placeholder="4"
            hint="Beats per bar"
            style={styles.timeSigField}
          />
          <View style={styles.beatUnitWrap}>
            <Text style={styles.fieldLabel}>BEAT UNIT</Text>
            <View style={styles.chipRow}>
              {DENOMINATORS.map((denominator) => {
                const selected = denominator === timeSigDenominator;
                return (
                  <Pressable
                    key={denominator}
                    onPress={() => {
                      markEdited();
                      setTimeSigDenominator(denominator);
                    }}
                    style={[
                      styles.chip,
                      selected && styles.chipActive,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={`Time signature denominator ${denominator}`}
                  >
                    <Text style={[styles.chipText, selected && styles.chipTextActive]}>
                      {denominator}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
        <ChoiceChips
          label="Difficulty"
          options={DIFFICULTY_OPTIONS}
          value={difficulty}
          onChange={(key) => {
            markEdited();
            setDifficulty(key);
          }}
        />
      </Card>

      <SectionHeader title="Tuning" note="String pitch matching" />
      <Card style={styles.card}>
        <TextField
          label="Tuning label"
          value={tuningLabel}
          onChangeText={changeTuningLabel}
          placeholder={STANDARD_TUNING_LABEL}
          maxLength={120}
        />
        <Text style={[styles.fieldLabel, styles.presetLabel]}>PRESETS</Text>
        <View style={styles.presetWrap}>
          {TUNING_PRESETS.map((preset) => {
            const selected =
              tuningLabel.trim().toLowerCase() === preset.label.trim().toLowerCase() &&
              sameTuning(openStringMidis, preset.openStringMidis);
            return (
              <Pressable
                key={preset.id}
                onPress={() => selectTuningPreset(preset)}
                style={[styles.presetChip, selected && styles.presetChipActive]}
                accessibilityRole="button"
                accessibilityLabel={`Use ${preset.label} tuning`}
              >
                <Text
                  style={[
                    styles.presetChipText,
                    selected && styles.presetChipTextActive,
                  ]}
                >
                  {preset.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={styles.tuningPreview}>
          Open strings (1 → 6):{' '}
          {openStringMidis
            .map((midi, index) => `${STRING_LABELS[index + 1] ?? index + 1} ${midiToNoteName(midi)}`)
            .join(' · ')}
        </Text>
        <Text style={styles.tuningHint}>
          Presets set the open-string pitches; a custom label keeps the current open strings.
          Follow mode derives MIDI pitch from the tuning, string, and fret, so changing the
          tuning updates pitch matching and the note previews below.
        </Text>
      </Card>

      <SectionHeader title="TAB notes" note={`${notes.length} total`} />
      <Card style={styles.card}>
        <View style={styles.barNav}>
          <Pressable
            onPress={() => changeBarFilter(barFilter - 1)}
            disabled={barFilter <= 1}
            hitSlop={8}
            style={({ pressed }) => [
              styles.barNavButton,
              barFilter <= 1 && styles.barNavButtonDisabled,
              pressed && barFilter > 1 && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Previous bar"
          >
            <AppIcon name="chevronLeft" size={16} color={colors.text} />
          </Pressable>
          <View style={styles.barNavCopy}>
            <Text style={styles.barNavTitle}>
              Bar {barFilter} of {editorTotalBars}
            </Text>
            <Text style={styles.barNavMeta}>
              {barNotes.length} {barNotes.length === 1 ? 'note' : 'notes'} in this bar ·{' '}
              {editorBpb}/{timeSigDenominator}
            </Text>
          </View>
          <Pressable
            onPress={() => changeBarFilter(barFilter + 1)}
            disabled={barFilter >= editorTotalBars}
            hitSlop={8}
            style={({ pressed }) => [
              styles.barNavButton,
              barFilter >= editorTotalBars && styles.barNavButtonDisabled,
              pressed && barFilter < editorTotalBars && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Next bar"
          >
            <AppIcon name="chevronRight" size={16} color={colors.text} />
          </Pressable>
        </View>
        <Text style={styles.barNavHint}>
          Notes are filtered by bar so long charts stay manageable. Change a note's Bar field to
          move it to another bar.
        </Text>

        {barNotes.length ? (
          barNotes.map((note) => {
            const noteIndex = notes.findIndex((entry) => entry.key === note.key);
            const fretNumber = parseNumberInput(note.fret);
            const midi =
              fretNumber !== null &&
              Number.isInteger(fretNumber) &&
              fretNumber >= RIFF_MIN_FRET &&
              fretNumber <= RIFF_MAX_FRET
                ? midiForFret(note.string, fretNumber, openStringMidis)
                : null;
            return (
              <View key={note.key} style={styles.noteCard}>
                <View style={styles.noteHead}>
                  <View style={styles.noteHeadCopy}>
                    <Text style={styles.noteHeadTitle}>Note {noteIndex + 1}</Text>
                    <Text style={styles.noteHeadMeta}>
                      {STRING_LABELS[note.string] ?? note.string} string · fret{' '}
                      {note.fret.trim() || '—'} ·{' '}
                      {midi !== null
                        ? `${midiToNoteName(midi)} · MIDI ${midi}`
                        : 'MIDI needs a valid fret'}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => deleteNote(note.key)}
                    hitSlop={8}
                    style={({ pressed }) => [
                      styles.noteDelete,
                      pressed && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete note ${noteIndex + 1}`}
                  >
                    <AppIcon name="trash" size={13} color={colors.rose} />
                  </Pressable>
                </View>

                <View style={styles.noteGrid}>
                  <TextField
                    label="Bar"
                    value={note.bar}
                    onChangeText={(value) => updateNote(note.key, { bar: value })}
                    keyboardType="numeric"
                    style={styles.noteField}
                  />
                  <TextField
                    label="Beat"
                    value={note.beat}
                    onChangeText={(value) => updateNote(note.key, { beat: value })}
                    keyboardType="decimal-pad"
                    style={styles.noteField}
                  />
                  <TextField
                    label="Duration (beats)"
                    value={note.duration}
                    onChangeText={(value) =>
                      updateNote(note.key, { duration: value })
                    }
                    keyboardType="decimal-pad"
                    style={styles.noteField}
                  />
                  <TextField
                    label="Fret"
                    value={note.fret}
                    onChangeText={(value) => updateNote(note.key, { fret: value })}
                    keyboardType="numeric"
                    style={styles.noteField}
                  />
                </View>

                <Text style={styles.fieldLabel}>STRING</Text>
                <View style={styles.stringRow}>
                  {STRING_NUMBERS.map((string) => {
                    const selected = note.string === string;
                    return (
                      <Pressable
                        key={string}
                        onPress={() => updateNote(note.key, { string })}
                        style={[
                          styles.stringOption,
                          selected && styles.stringOptionActive,
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel={`String ${string} ${STRING_LABELS[string]}`}
                      >
                        <Text
                          style={[
                            styles.stringOptionLabel,
                            selected && styles.stringOptionLabelActive,
                          ]}
                        >
                          {STRING_LABELS[string]}
                        </Text>
                        <Text style={styles.stringOptionNumber}>{string}</Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={styles.fieldLabel}>TECHNIQUE</Text>
                <View style={styles.techniqueRow}>
                  {TECHNIQUE_OPTIONS.map((option) => {
                    const selected =
                      option.key === 'none'
                        ? note.technique === null
                        : note.technique === option.key;
                    return (
                      <Pressable
                        key={option.key}
                        onPress={() =>
                          setNoteTechnique(
                            note.key,
                            option.key === 'none' ? null : option.key,
                          )
                        }
                        style={[
                          styles.techniqueChip,
                          selected && styles.techniqueChipActive,
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel={`Technique ${option.label}`}
                      >
                        <Text
                          style={[
                            styles.techniqueChipText,
                            selected && styles.techniqueChipTextActive,
                          ]}
                        >
                          {option.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {note.technique === 'slide' ? (
                  <>
                    <Text style={styles.techniqueHint}>
                      Slide from and slide to are optional fret endpoints. Follow mode accepts
                      either endpoint as a correct pitch.
                    </Text>
                    <View style={styles.noteGrid}>
                      <TextField
                        label="Slide from (fret)"
                        value={note.slideFrom}
                        onChangeText={(value) =>
                          updateNote(note.key, { slideFrom: value })
                        }
                        keyboardType="numeric"
                        placeholder="Optional"
                        style={styles.noteField}
                      />
                      <TextField
                        label="Slide to (fret)"
                        value={note.slideTo}
                        onChangeText={(value) =>
                          updateNote(note.key, { slideTo: value })
                        }
                        keyboardType="numeric"
                        placeholder="Optional"
                        style={styles.noteField}
                      />
                    </View>
                  </>
                ) : null}
              </View>
            );
          })
        ) : (
          <View style={styles.emptyBar}>
            <AppIcon name="guitar" size={18} color={colors.faint} />
            <Text style={styles.emptyBarText}>
              No notes in bar {barFilter}. Add a note to place it at the first free slot in this
              bar.
            </Text>
          </View>
        )}

        <OutlineButton
          label={`Add note in bar ${barFilter}`}
          icon="plus"
          onPress={addNote}
          style={{ marginTop: 10 }}
        />
      </Card>

      {errors.length ? (
        <Card style={[styles.card, styles.errorCard]} accent={colors.rose}>
          <View style={styles.errorHead}>
            <AppIcon name="alert-triangle" size={14} color={colors.rose} />
            <Text style={styles.errorTitle}>Fix these before saving</Text>
          </View>
          {errors.slice(0, 8).map((message, index) => (
            <Text key={`${index}-${message}`} style={styles.errorLine}>
              • {message}
            </Text>
          ))}
          {errors.length > 8 ? (
            <Text style={styles.errorLine}>…and {errors.length - 8} more.</Text>
          ) : null}
        </Card>
      ) : null}

      <GoldButton
        label={saveLabel}
        icon="check-circle"
        onPress={handleSave}
        style={{ marginTop: 14 }}
      />
      <OutlineButton
        label="Cancel"
        icon="x"
        onPress={handleBack}
        style={{ marginTop: 8 }}
      />
      <Text style={styles.saveHint}>
        Changes stay on this device. MIDI notes are derived from tuning, string, and fret;
        technique labels are displayed but only pitch matching is scored.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 14,
  },
  overrideCard: {
    padding: 12,
    marginBottom: 10,
  },
  overrideRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  overrideText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 14,
    color: colors.gold,
  },
  fieldGap: {
    marginTop: 10,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  metaField: {
    flexGrow: 1,
    flexBasis: 130,
  },
  timeSigRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginTop: 10,
    marginBottom: 12,
  },
  timeSigField: {
    width: 112,
  },
  beatUnitWrap: {
    flex: 1,
    minWidth: 0,
    paddingTop: 2,
  },
  fieldLabel: {
    fontFamily: fonts.semibold,
    fontSize: 8,
    letterSpacing: 0.9,
    textTransform: 'uppercase',
    color: colors.faint,
    marginBottom: 6,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    minWidth: 36,
    alignItems: 'center',
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.025)',
  },
  chipActive: {
    borderColor: colors.tealBorder,
    backgroundColor: colors.tealSoft,
  },
  chipText: {
    fontFamily: fonts.semibold,
    fontSize: 10,
    color: colors.muted,
  },
  chipTextActive: {
    color: colors.teal,
  },
  presetLabel: {
    marginTop: 12,
  },
  presetWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  presetChip: {
    paddingHorizontal: 10,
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
    fontFamily: fonts.medium,
    fontSize: 9,
    color: colors.muted,
  },
  presetChipTextActive: {
    color: colors.violet,
  },
  tuningPreview: {
    fontFamily: fonts.medium,
    fontSize: 9,
    lineHeight: 14,
    color: colors.teal,
    marginTop: 10,
  },
  tuningHint: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    lineHeight: 13,
    color: colors.faint,
    marginTop: 5,
  },
  barNav: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  barNavButton: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: 'rgba(255,255,255,0.035)',
  },
  barNavButtonDisabled: {
    opacity: 0.35,
  },
  barNavCopy: {
    flex: 1,
    alignItems: 'center',
  },
  barNavTitle: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    color: colors.text,
  },
  barNavMeta: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    color: colors.faint,
    marginTop: 2,
  },
  barNavHint: {
    fontFamily: fonts.regular,
    fontSize: 8,
    lineHeight: 12,
    color: colors.faint,
    marginTop: 7,
    marginBottom: 4,
  },
  noteCard: {
    marginTop: 10,
    padding: 11,
    borderRadius: radii.md ?? 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.022)',
  },
  noteHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 8,
  },
  noteHeadCopy: {
    flex: 1,
    minWidth: 0,
  },
  noteHeadTitle: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.text,
  },
  noteHeadMeta: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    lineHeight: 12.5,
    color: colors.teal,
    marginTop: 2,
  },
  noteDelete: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.roseBorder,
    backgroundColor: colors.roseSoft,
  },
  noteGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  noteField: {
    flexGrow: 1,
    flexBasis: 128,
  },
  stringRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 10,
  },
  stringOption: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.025)',
  },
  stringOptionActive: {
    borderColor: colors.tealBorder,
    backgroundColor: colors.tealSoft,
  },
  stringOptionLabel: {
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: colors.muted,
  },
  stringOptionLabelActive: {
    color: colors.teal,
  },
  stringOptionNumber: {
    fontFamily: fonts.regular,
    fontSize: 6.5,
    color: colors.faint,
    marginTop: 1,
  },
  techniqueRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  techniqueChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.025)',
  },
  techniqueChipActive: {
    borderColor: colors.goldBorder,
    backgroundColor: colors.goldSoft,
  },
  techniqueChipText: {
    fontFamily: fonts.semibold,
    fontSize: 9,
    color: colors.muted,
  },
  techniqueChipTextActive: {
    color: colors.gold,
  },
  techniqueHint: {
    fontFamily: fonts.regular,
    fontSize: 8,
    lineHeight: 12,
    color: colors.faint,
    marginTop: 8,
    marginBottom: 8,
  },
  emptyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
    paddingVertical: 8,
  },
  emptyBarText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 14,
    color: colors.muted,
  },
  errorCard: {
    marginTop: 12,
    borderColor: colors.roseBorder,
    backgroundColor: colors.roseSoft,
  },
  errorHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 6,
  },
  errorTitle: {
    fontFamily: fonts.semibold,
    fontSize: 10.5,
    color: colors.rose,
  },
  errorLine: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 14,
    color: colors.rose,
  },
  saveHint: {
    fontFamily: fonts.regular,
    fontSize: 8.5,
    lineHeight: 13,
    color: colors.faint,
    textAlign: 'center',
    marginTop: 10,
  },
  pressed: {
    opacity: 0.75,
  },
});
