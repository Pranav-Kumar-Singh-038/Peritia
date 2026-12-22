import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EK_HASEENA_THI,
  RIFF_CHARTS,
  STANDARD_TUNING_LABEL,
  STANDARD_TUNING_MIDI,
} from '../src/data/riffCharts.ts';
import {
  acceptedMidis,
  barCountForChart,
  beatsPerBar,
  fretForMidiOnString,
  isPitchAccepted,
  midiForFret,
  openStringMidisForChart,
  placeMidiOnGuitar,
} from '../src/logic/riff.ts';
import {
  RIFF_FILE_FORMAT,
  RIFF_FILE_VERSION,
  barBeatForStartBeat,
  buildRiffLibrary,
  nextFreeBeatInBar,
  normalizeRiffChart,
  normalizeRiffCharts,
  parseRiffChartFile,
  resolveActiveRiffChartId,
  serializeRiffChartFile,
  startBeatForBarBeat,
  validateRiffChart,
} from '../src/logic/riffLibrary.ts';
import type { RiffChart } from '../src/types.ts';

function customChart(id = 'custom-one'): RiffChart {
  return {
    id,
    title: 'My Riff',
    artist: 'Custom',
    source: 'Played into Peritia',
    tuning: STANDARD_TUNING_LABEL,
    tempo: 100,
    timeSignature: [4, 4],
    difficulty: 'easy',
    custom: true,
    notes: [
      { startBeat: 0, durationBeats: 1, midi: 64, string: 1, fret: 0 },
      { startBeat: 1, durationBeats: 1, midi: 65, string: 1, fret: 1 },
    ],
    totalBeats: 4,
  };
}

test('riff library merges bundled charts with overrides and custom riffs', () => {
  const override: RiffChart = {
    ...EK_HASEENA_THI,
    title: 'Edited lead line',
    tempo: 90,
    notes: [
      { startBeat: 0, durationBeats: 1, midi: 67, string: 1, fret: 3 },
      { startBeat: 1, durationBeats: 1, midi: 69, string: 1, fret: 5 },
    ],
    totalBeats: 96,
  };
  const custom = customChart();
  const secondBundled: RiffChart = {
    ...customChart('bundled-two'),
    title: 'Bundled Two',
    custom: false,
  };
  const library = buildRiffLibrary(
    [override, custom],
    [EK_HASEENA_THI, secondBundled],
  );

  assert.equal(library.length, 3);
  const bundled = library.find((item) => item.chart.id === EK_HASEENA_THI.id);
  assert.ok(bundled);
  assert.equal(bundled.chart.title, 'Edited lead line');
  assert.equal(bundled.builtIn, true);
  assert.equal(bundled.overridden, true);
  assert.equal(bundled.canReset, true);
  assert.equal(bundled.canDelete, false);
  assert.equal(bundled.custom, false);

  const untouched = library.find((item) => item.chart.id === 'bundled-two');
  assert.ok(untouched);
  assert.equal(untouched.overridden, false);
  assert.equal(untouched.canReset, false);
  assert.deepEqual(untouched.chart.openStringMidis, STANDARD_TUNING_MIDI);

  assert.equal(
    buildRiffLibrary([override, custom]).length,
    RIFF_CHARTS.length + 1,
  );

  const customItem = library.find((item) => item.chart.id === 'custom-one');
  assert.ok(customItem);
  assert.equal(customItem.builtIn, false);
  assert.equal(customItem.custom, true);
  assert.equal(customItem.canDelete, true);
  assert.equal(customItem.canReset, false);
  assert.equal(customItem.chart.custom, true);

  // Reset is represented by removing the override from customRiffs.
  const resetLibrary = buildRiffLibrary([custom]);
  const restored = resetLibrary.find((item) => item.chart.id === EK_HASEENA_THI.id);
  assert.ok(restored);
  assert.equal(restored.overridden, false);
  assert.equal(restored.chart.title, EK_HASEENA_THI.title);
});

test('normalization keeps valid saved data, dedupes IDs, and drops malformed charts', () => {
  const raw = [
    null,
    { id: '', title: 'Missing id', notes: [] },
    {
      id: EK_HASEENA_THI.id,
      title: 'Override first',
      tuning: 'Standard E A D G B e',
      notes: [{ startBeat: 0, string: 1, fret: 3 }],
    },
    {
      id: 'custom-minimal',
      title: 'Custom minimal',
      custom: true,
      tuning: 'Standard E A D G B e',
      notes: [
        { startBeat: 2, string: 2, fret: 1, durationBeats: 2 },
        { startBeat: 0, string: 1, fret: 0, durationBeats: 1 },
        { startBeat: 1, string: 9, fret: 0 },
        { startBeat: -1, string: 1, fret: 0 },
        'bad-note',
      ],
      totalBeats: 3,
    },
    {
      id: 'custom-minimal',
      title: 'Custom minimal latest',
      tuning: 'Drop D (D A D G B e)',
      notes: [{ startBeat: 0, string: 6, fret: 2 }],
    },
  ] as unknown as RiffChart[];

  const normalized = normalizeRiffCharts(raw);
  assert.equal(normalized.length, 2);

  const bundledOverride = normalized.find((chart) => chart.id === EK_HASEENA_THI.id);
  assert.ok(bundledOverride);
  assert.equal('custom' in bundledOverride, false);
  assert.equal(bundledOverride.notes[0].midi, 67);
  assert.equal(bundledOverride.totalBeats, 4);

  const custom = normalized.filter((chart) => chart.id === 'custom-minimal');
  assert.equal(custom.length, 1);
  assert.equal(custom[0].title, 'Custom minimal latest');
  assert.equal(custom[0].custom, true);
  assert.equal(custom[0].notes[0].midi, 40); // low D open string + fret 2
  assert.deepEqual(custom[0].openStringMidis, [64, 59, 55, 50, 45, 38]);

  const legacy = normalizeRiffChart({
    id: 'legacy-custom',
    title: 'Legacy',
    tempo: 105,
    tuning: STANDARD_TUNING_LABEL,
    notes: [
      { startBeat: 1, durationBeats: 1, midi: 65, string: 1, fret: 1 },
      { startBeat: 0, durationBeats: 1, midi: 64, string: 1, fret: 0 },
    ],
    totalBeats: 8,
  });
  assert.ok(legacy);
  assert.equal(legacy.tempo, 105);
  assert.deepEqual(
    legacy.notes.map((note) => note.startBeat),
    [0, 1],
  );
  assert.deepEqual(legacy.openStringMidis, STANDARD_TUNING_MIDI);
  assert.equal(legacy.totalBeats, 8);
  assert.equal(normalizeRiffChart({ id: 'empty', notes: [] }), null);
  assert.equal(normalizeRiffChart({ title: 'no id', notes: legacy.notes }), null);
});

test('strict validation accepts full tab metadata and reports useful errors', () => {
  const valid = validateRiffChart(
    {
      id: 'drop-d-riff',
      title: ' Drop D Riff ',
      artist: '',
      source: 'Hand written',
      tuning: 'Drop D (D A D G B e)',
      tempo: 96,
      timeSignature: [3, 4],
      difficulty: 'medium',
      totalBeats: 6,
      notes: [
        {
          startBeat: 4,
          durationBeats: 2,
          string: 6,
          fret: 0,
          technique: 'slide',
          slideFrom: 0,
          slideTo: 2,
        },
        {
          startBeat: 0,
          durationBeats: 1,
          string: 1,
          fret: 3,
          technique: 'legato',
          slideFrom: 9, // ignored because technique is not slide
        },
      ],
    },
    {
      custom: true,
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-21T00:00:00.000Z',
    },
  );

  assert.equal(valid.ok, true);
  if (!valid.ok) return;
  assert.equal(valid.chart.id, 'drop-d-riff');
  assert.equal(valid.chart.title, 'Drop D Riff');
  assert.equal(valid.chart.artist, 'Unknown');
  assert.equal(valid.chart.tuning, 'Drop D (D A D G B e)');
  assert.deepEqual(valid.chart.openStringMidis, [64, 59, 55, 50, 45, 38]);
  assert.equal(valid.chart.totalBeats, 6);
  assert.equal(valid.chart.custom, true);
  assert.equal(valid.chart.createdAt, '2026-12-20T00:00:00.000Z');
  assert.equal(valid.chart.updatedAt, '2026-12-21T00:00:00.000Z');
  assert.equal(valid.chart.notes.length, 2);
  assert.equal(valid.chart.notes[0].startBeat, 0);
  assert.equal(valid.chart.notes[0].midi, 67);
  assert.equal(valid.chart.notes[0].technique, 'legato');
  assert.equal('slideFrom' in valid.chart.notes[0], false);
  assert.equal(valid.chart.notes[1].startBeat, 4);
  assert.equal(valid.chart.notes[1].midi, 38);
  assert.equal(valid.chart.notes[1].slideTo, 2);

  const overridden = validateRiffChart(valid.chart, {
    id: 'new-id',
    custom: false,
  });
  assert.equal(overridden.ok, true);
  if (overridden.ok) {
    assert.equal(overridden.chart.id, 'new-id');
    assert.equal('custom' in overridden.chart, false);
  }

  const missingTitleAndNotes = validateRiffChart({ id: 'bad' });
  assert.equal(missingTitleAndNotes.ok, false);
  if (!missingTitleAndNotes.ok) {
    assert.ok(missingTitleAndNotes.errors.includes('Title is required.'));
    assert.ok(missingTitleAndNotes.errors.includes('Riff must include a notes list.'));
  }

  const invalid = validateRiffChart({
    id: 'invalid',
    title: 'Invalid',
    tempo: 210,
    timeSignature: [4, 3],
    difficulty: 'expert',
    totalBeats: 2,
    notes: [
      { startBeat: 0, durationBeats: 0.01, string: 7, fret: 25, technique: 'slide', slideFrom: 30 },
      { startBeat: 3, durationBeats: 1, string: 1, fret: 0, technique: 'pick' },
    ],
  });
  assert.equal(invalid.ok, false);
  if (!invalid.ok) {
    assert.ok(invalid.errors.some((error) => error.includes('Tempo must be')));
    assert.ok(invalid.errors.some((error) => error.includes('denominator')));
    assert.ok(invalid.errors.some((error) => error.includes('Difficulty must be')));
    assert.ok(invalid.errors.some((error) => error.includes('Note 1: duration')));
    assert.ok(invalid.errors.some((error) => error.includes('Note 1: string')));
    assert.ok(invalid.errors.some((error) => error.includes('Note 1: fret')));
    assert.ok(invalid.errors.some((error) => error.includes('Note 1: slide from')));
    assert.ok(invalid.errors.some((error) => error.includes('Note 2: technique')));
    assert.ok(invalid.errors.some((error) => error.includes('Riff length is shorter')));
  }

  const badOpenStrings = validateRiffChart({
    id: 'bad-tuning',
    title: 'Bad tuning',
    tuning: 'Custom',
    openStringMidis: [64, 59],
    notes: [{ startBeat: 0, string: 1, fret: 0 }],
  });
  assert.equal(badOpenStrings.ok, false);
  if (!badOpenStrings.ok) {
    assert.ok(badOpenStrings.errors.some((error) => error.includes('Open strings')));
  }
});

test('riff JSON export/import round-trips and accepts raw chart objects', () => {
  const chart = validateRiffChart({
    id: 'custom-roundtrip',
    title: 'Round Trip',
    artist: 'Tester',
    source: 'Editor',
    tuning: 'Drop D (D A D G B e)',
    tempo: 90,
    timeSignature: [4, 4],
    difficulty: 'hard',
    notes: [
      {
        startBeat: 0,
        durationBeats: 1,
        string: 6,
        fret: 0,
        technique: 'slide',
        slideTo: 2,
      },
    ],
    totalBeats: 4,
  });
  assert.equal(chart.ok, true);
  if (!chart.ok) return;
  const exported = serializeRiffChartFile(chart.chart, '2026-12-22T00:00:00.000Z');
  const parsedEnvelope = JSON.parse(exported) as Record<string, unknown>;
  assert.equal(parsedEnvelope.format, RIFF_FILE_FORMAT);
  assert.equal(parsedEnvelope.version, RIFF_FILE_VERSION);
  assert.equal(parsedEnvelope.exportedAt, '2026-12-22T00:00:00.000Z');

  const imported = parseRiffChartFile(exported);
  assert.equal(imported.ok, true);
  if (imported.ok) {
    assert.deepEqual(imported.chart, chart.chart);
  }

  const raw = parseRiffChartFile(
    JSON.stringify({
      title: 'My Custom Riff!',
      tuning: 'Standard E A D G B e',
      notes: [{ startBeat: 0, string: 1, fret: 0 }],
    }),
  );
  assert.equal(raw.ok, true);
  if (raw.ok) {
    assert.equal(raw.chart.id, 'custom-my-custom-riff');
  }

  const withFallback = parseRiffChartFile(
    JSON.stringify({ title: 'No id', notes: [{ startBeat: 0, string: 1, fret: 0 }] }),
    { fallbackId: 'riff-generated' },
  );
  assert.equal(withFallback.ok, true);
  if (withFallback.ok) assert.equal(withFallback.chart.id, 'riff-generated');

  const failures = [
    parseRiffChartFile('{bad json'),
    parseRiffChartFile('[]'),
    parseRiffChartFile(JSON.stringify({ format: 'other.app', chart: {} })),
    parseRiffChartFile(
      JSON.stringify({ format: RIFF_FILE_FORMAT, version: 2, chart: {} }),
    ),
    parseRiffChartFile(JSON.stringify({ format: RIFF_FILE_FORMAT, version: 1 })),
  ];
  for (const failure of failures) {
    assert.equal(failure.ok, false);
    assert.ok(failure.errors.length > 0);
  }
});

test('bar/beat helpers and tuning-aware pitch helpers support alternate tunings', () => {
  assert.equal(startBeatForBarBeat(1, 1, 4), 0);
  assert.equal(startBeatForBarBeat(2, 1.5, 3), 3.5);
  assert.deepEqual(barBeatForStartBeat(0, 4), { bar: 1, beat: 1 });
  assert.deepEqual(barBeatForStartBeat(4, 3), { bar: 2, beat: 2 });
  assert.deepEqual(barBeatForStartBeat(3, 3), { bar: 2, beat: 1 });

  assert.equal(nextFreeBeatInBar([], 1, 4), 0);
  assert.equal(
    nextFreeBeatInBar([{ startBeat: 0 }, { startBeat: 0.5 }, { startBeat: 1 }], 1, 4),
    1.5,
  );
  assert.equal(
    nextFreeBeatInBar(
      [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].map((startBeat) => ({ startBeat })),
      1,
      4,
    ),
    0,
  );

  const dropD = [64, 59, 55, 50, 45, 38];
  assert.deepEqual(
    openStringMidisForChart({ tuning: 'Drop D (D A D G B e)' }),
    dropD,
  );
  assert.deepEqual(
    openStringMidisForChart({ tuning: 'Unknown tuning' }),
    STANDARD_TUNING_MIDI,
  );
  assert.deepEqual(
    openStringMidisForChart({
      tuning: 'Unknown tuning',
      openStringMidis: dropD,
    }),
    dropD,
  );
  assert.equal(midiForFret(6, 2, dropD), 40);
  assert.equal(midiForFret(1, 0), 64);
  assert.equal(fretForMidiOnString(6, 40, dropD), 2);
  assert.equal(fretForMidiOnString(6, 40), 0);
  assert.equal(fretForMidiOnString(1, 60, dropD), -4);
  assert.deepEqual(placeMidiOnGuitar(38, dropD), {
    midi: 38,
    string: 6,
    fret: 0,
  });
  assert.deepEqual(placeMidiOnGuitar(40), { midi: 40, string: 6, fret: 0 });
  assert.equal(placeMidiOnGuitar(127, dropD), null);

  const slideNote = {
    startBeat: 0,
    durationBeats: 1,
    midi: 40,
    string: 6,
    fret: 2,
    technique: 'slide' as const,
    slideFrom: 0,
    slideTo: 4,
  };
  assert.deepEqual(acceptedMidis(slideNote, dropD), [40, 38, 42]);
  assert.equal(isPitchAccepted(slideNote, 42, dropD), true);
  assert.equal(isPitchAccepted(slideNote, 42), false);

  assert.equal(beatsPerBar({ timeSignature: [5, 4] }), 5);
  assert.equal(beatsPerBar({ timeSignature: [0, 4] }), 1);
  assert.equal(
    barCountForChart({
      timeSignature: [3, 4],
      totalBeats: 6,
      notes: [
        { startBeat: 0, durationBeats: 1, midi: 60, string: 1, fret: 0 },
      ],
    }),
    2,
  );
  assert.equal(
    barCountForChart({
      timeSignature: [4, 4],
      totalBeats: 4,
      notes: [
        { startBeat: 8, durationBeats: 1, midi: 60, string: 1, fret: 0 },
      ],
    }),
    3,
  );
});

test('active riff resolution falls back safely when a saved riff is missing', () => {
  const custom = customChart();
  assert.equal(resolveActiveRiffChartId(undefined, []), EK_HASEENA_THI.id);
  assert.equal(resolveActiveRiffChartId('missing-id', []), EK_HASEENA_THI.id);
  assert.equal(resolveActiveRiffChartId('custom-one', [custom]), 'custom-one');
  assert.equal(
    resolveActiveRiffChartId(EK_HASEENA_THI.id, [custom]),
    EK_HASEENA_THI.id,
  );
});
