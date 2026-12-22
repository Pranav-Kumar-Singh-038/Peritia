export type SkillId =
  | 'guitar'
  | 'harmonica'
  | 'sketching'
  | 'three-d'
  | 'language'
  | 'dsa'
  | 'bodybuilding'
  | 'martial-arts'
  | 'finance';

export type SkillType = 'assessed' | 'continuous';

export type SkillCategory = 'Music' | 'Creative' | 'Knowledge' | 'Physical' | 'Life';

export type AttributeKey =
  | 'strength'
  | 'endurance'
  | 'agility'
  | 'dexterity'
  | 'focus'
  | 'discipline'
  | 'creativity'
  | 'vitality';

export type QuestKind = 'main' | 'side';
export type QuestSource = 'curated' | 'custom';
export type QuestDifficulty = 'easy' | 'medium' | 'hard';
export type AssessmentMode = 'initial' | 'reassessment' | 'rank-trial';
export type ToastTone = 'default' | 'success' | 'gold' | 'danger';
export type ActivityType =
  | 'quest'
  | 'assessment'
  | 'rank-up'
  | 'finance'
  | 'checkin'
  | 'badge'
  | 'system';

export type RiffMode = 'follow' | 'learn' | 'perform';

export type RiffTechnique = 'slide' | 'legato' | 'bend';

export interface RiffNote {
  /** Beat position from the start of the chart. Beat 0 is the first beat. */
  startBeat: number;
  durationBeats: number;
  midi: number;
  /** 1 = high e, 2 = B, 3 = G, 4 = D, 5 = A, 6 = low E. */
  string: number;
  fret: number;
  technique?: RiffTechnique;
  /** Fret the note slides from, when technique is slide. */
  slideFrom?: number;
  /** Fret the note slides to, when the slide crosses into the next note. */
  slideTo?: number;
}

export interface RiffChart {
  id: string;
  title: string;
  artist: string;
  source: string;
  tuning: string;
  tempo: number;
  timeSignature: [number, number];
  difficulty: 'easy' | 'medium' | 'hard';
  /**
   * MIDI note of each open string, indexed by string number - 1
   * (0 = string 1 high e, 5 = string 6 low E). Defaults to standard tuning.
   */
  openStringMidis?: number[];
  notes: RiffNote[];
  totalBeats: number;
  /** True for riffs recorded or created inside Peritia. */
  custom?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type RiffNoteGrade =
  | 'perfect'
  | 'good'
  | 'late'
  | 'miss'
  | 'wrong'
  | 'hit'
  | 'skipped'
  | 'missed';

export interface RiffNoteResult {
  index: number;
  expectedMidi: number;
  detectedMidi?: number;
  pitchCorrect: boolean;
  /** Legacy timed-mode timing. Follow mode derives speed from playedAtMs/intervalMs. */
  timingMs?: number;
  /** Legacy timed-mode timing score. Follow mode stores 0. */
  timingScore: number;
  grade: RiffNoteGrade;
  /** Follow mode: matched note onset in milliseconds from the start of the take. */
  playedAtMs?: number;
  /** Follow mode: milliseconds since the previous matched onset, when usable. */
  intervalMs?: number;
  /** Follow mode: tab beat distance from the previous matched note. */
  intervalBeats?: number;
  /** Follow mode: local BPM for the interval ending at this note. */
  localBpm?: number;
  /** Follow mode: extra time versus recent pace when a transition dragged. */
  hesitationMs?: number;
  /** Follow mode: note length from the native onNoteEnd event, when available. */
  durationMs?: number;
}

export interface RiffFollowWrongAttempt {
  expectedIndex: number;
  expectedMidi: number;
  heardMidi: number;
  /** Milliseconds from the start of the Follow take. */
  atMs: number;
  durationMs?: number;
}

export interface RiffTake {
  id: string;
  chartId: string;
  chartTitle: string;
  /** 'follow' for adaptive takes; 'learn' and 'perform' remain readable legacy takes. */
  mode: RiffMode;
  /** Follow mode stores the chart's reference BPM; legacy takes store practice tempo. */
  tempo: number;
  pitchAccuracy: number;
  /** Legacy timed-mode timing accuracy. Follow mode stores 0. */
  timingAccuracy: number;
  /** Follow mode uses note accuracy (0-100) so slow clean takes are not penalised. */
  score: number;
  streak: number;
  notesHit: number;
  notesTotal: number;
  durationMs: number;
  calibrationMs: number;
  xpAwarded: number;
  noteResults: RiffNoteResult[];
  createdAt: string;
  /** Follow mode: measured average BPM, excluding pauses. */
  averageBpm?: number;
  /** Follow mode: average BPM as a percentage of the chart reference tempo. */
  speedPercent?: number;
  /** Follow mode: wrong pitches heard while the tab stayed on the expected note. */
  wrongAttempts?: RiffFollowWrongAttempt[];
  skippedCount?: number;
  missedCount?: number;
  hesitationCount?: number;
}

export interface MetricDef {
  key: string;
  label: string;
  short: string;
  weight: number;
  description: string;
  rubric: {
    low: string;
    mid: string;
    high: string;
  };
}

export interface SkillState {
  id: SkillId;
  name: string;
  category: SkillCategory;
  type: SkillType;
  description: string;
  icon: string;
  accent: string;
  metrics: MetricDef[];
  keyMetrics: string[];
  demoTitles: string[];
  level: number;
  certifiedLevel: number;
  xp: number;
  assessedAt: string | null;
  scores: Record<string, number> | null;
}

export interface QuestDef {
  id: string;
  title: string;
  description: string;
  skillId: SkillId;
  kind: QuestKind;
  source: QuestSource;
  difficulty: QuestDifficulty;
  xp: number;
  targetCount: number;
  repeatable: boolean;
  metricKey?: string;
  demoKey?: string;
  secondarySkillIds?: SkillId[];
}

export interface ActiveQuest {
  id: string;
  questId: string;
  title: string;
  description: string;
  skillId: SkillId;
  kind: QuestKind;
  source: QuestSource;
  difficulty: QuestDifficulty;
  xp: number;
  targetCount: number;
  progress: number;
  repeatable: boolean;
  metricKey?: string;
  demoKey?: string;
  secondarySkillIds?: SkillId[];
  addedAt: string;
}

export interface QuestCompletion {
  id: string;
  questId: string;
  title: string;
  skillId: SkillId;
  kind: QuestKind;
  xp: number;
  completedAt: string;
  notes?: string;
  evidence?: string;
  demoKey?: string;
  secondarySkillIds?: SkillId[];
}

export interface Assessment {
  id: string;
  skillId: SkillId;
  mode: AssessmentMode;
  scores: Record<string, number>;
  weightedScore: number;
  previousLevel: number;
  newLevel: number;
  previousRank: number;
  newRank: number;
  passedGate: boolean;
  gateNotes?: string;
  note?: string;
  createdAt: string;
}

export interface FinanceValues {
  income: number;
  expenses: number;
  netWorth: number;
  emergencyMonths: number;
  passiveIncome: number;
  runwayYears: number;
  debtToIncome: number;
}

export interface FinanceCheckin extends FinanceValues {
  id: string;
  month: string;
  savingsRate: number;
  score: number;
  level: number;
  note?: string;
  createdAt: string;
}

export interface DailyCheckin {
  id: string;
  date: string;
  sleepHours: number;
  sleepQuality: number;
  nutrition: number;
  mood: number;
  energy: number;
  note?: string;
  createdAt: string;
}

export type NutritionReceiptOperation = 'upsert' | 'delete';

export interface NutritionDailyReceipt {
  v: 1;
  id: string;
  sourceApp: string;
  sourceRecordIds?: string[];
  dedupeKey: string;
  kind: 'nutrition.daily';
  occurredAt: string;
  localDate: string;
  recordedAt: string;
  /** Numeric totals keyed by canonical output name. Field names carry their units. */
  payload: Record<string, number>;
  provenance?: {
    source?: string;
    sourceDbSchema?: number;
    aggregation?: string;
    [key: string]: string | number | boolean | undefined;
  };
  /** Delete tombstones suppress older out-of-order upserts. */
  deleted?: boolean;
  operation?: NutritionReceiptOperation;
}

export interface EarnedBadge {
  id: string;
  earnedAt: string;
  skillId?: SkillId;
}

export interface ActivityEvent {
  id: string;
  type: ActivityType;
  title: string;
  detail: string;
  xp?: number;
  skillId?: SkillId;
  createdAt: string;
}

export interface StreakState {
  current: number;
  longest: number;
  lastActiveDate: string | null;
}

export interface AppSettings {
  currency: string;
  hapticsEnabled: boolean;
  assessmentReminders: boolean;
  /** Microphone latency compensation for the Riff Trainer, in milliseconds. */
  riffCalibrationMs: number;
  /** Riff Trainer input sensitivity, 0 (least) to 100 (most). Controls the noise gate. */
  riffSensitivity: number;
  /** Minimum YIN confidence (0.30–0.95) before a pitch is reported. */
  riffMinConfidence: number;
  /** How far detected frames may drift, in cents, while counting as the same note. */
  riffPitchTolerance: number;
  /** Number of agreeing frames (2–4) required before a pitch is reported. */
  riffStabilityFrames: number;
  /** Lowest detected frequency in Hz. */
  riffMinFreq: number;
  /** Highest detected frequency in Hz. */
  riffMaxFreq: number;
  /** Tune mode selected strings (1 = high e, 6 = low E). */
  riffTuneStrings: number[];
  /** Allow Tune mode to place dots on more than one string. */
  riffTuneMulti: boolean;
  /** Tune mode fretboard start fret (0–23). */
  riffFretStart: number;
  /** Tune mode fretboard end fret (1–24). */
  riffFretEnd: number;
  /** Last riff selected in the trainer library. */
  riffActiveChartId: string;
  /** Legacy saved practice tempos (BPM, 30–200). Follow mode ignores these. */
  riffTempos: Record<string, number>;
}

export interface Profile {
  name: string;
  title: string;
  createdAt: string;
  onboarded: boolean;
  demo: boolean;
}

export interface AppState {
  version: 1;
  profile: Profile;
  settings: AppSettings;
  skills: SkillState[];
  activeQuests: ActiveQuest[];
  customQuests: QuestDef[];
  completions: QuestCompletion[];
  assessments: Assessment[];
  financeCheckins: FinanceCheckin[];
  dailyCheckins: DailyCheckin[];
  nutritionReceipts: NutritionDailyReceipt[];
  earnedBadges: EarnedBadge[];
  events: ActivityEvent[];
  streak: StreakState;
  metDemoKeys: string[];
  riffTakes: RiffTake[];
  customRiffs: RiffChart[];
}

export interface RankGateCriterion {
  key: string;
  type: 'overall' | 'metric' | 'demonstration';
  title: string;
  description: string;
  metricKey?: string;
  minScore?: number;
  demoKey?: string;
  met: boolean;
}

export interface RankGate {
  skillId: SkillId;
  currentRank: number;
  targetRank: number;
  targetLevel: number;
  targetRankName: string;
  criteria: RankGateCriterion[];
  demoKey: string;
  demoTitle: string;
  allMet: boolean;
}

export interface AttributeScore {
  key: AttributeKey;
  label: string;
  short: string;
  value: number;
}

export interface DerivedCharacter {
  level: number;
  rank: number;
  rankLabel: string;
  title: string;
  totalXp: number;
  attributes: AttributeScore[];
  assessedSkills: number;
}

export interface BadgeDef {
  id: string;
  name: string;
  description: string;
  hint: string;
  icon: string;
  tier: 'bronze' | 'silver' | 'gold' | 'special';
}
