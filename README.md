# Peritia

> **Prove your proficiency.**  
> Real skills. Real levels.

Peritia is a personal life-RPG that turns real-world skill development into a character sheet. Every skill has a 0–100 proficiency level, ten ranks, a metric profile, quests, and optional evidence. Practice earns XP, but rank gates require you to demonstrate the metrics.

**Status:** v1 implemented — Android release APK built; Riff Trainer adaptive Follow mode with separate accuracy/speed scoring and a data-driven multi-riff library/editor with single-riff JSON import/export device-tested on a Pixel 9a; Follow mode also captures a temporary local WAV of the take for save-via-share-sheet after Results
**Last updated:** 2026-12-26

---

## 1. How to use this document

This README is the **source of truth** for the project.

- Every product, design, technical, and scope decision belongs here.
- Future decisions must be appended to the **Decision Log** and reflected in the relevant section.
- Superseded decisions must be marked as such, not deleted.
- If a mockup or implementation conflicts with this document, this document wins until it is explicitly updated.
- The static HTML files in `mockups/` are design references only. They are not production code.
- Known issues and future releases are tracked in section 15.

### Current workflow

1. Update this README before or alongside any product, design, or technical change.
2. Implement the change in `App.tsx` and `src/`.
3. Run `npm run typecheck`, `npm test`, and `npx expo-doctor`.
4. Build and test the Android app.
5. Append any new decision to the Decision Log.

### Run locally

```bash
npm install
npm start          # Expo development server
npm run android    # native debug build on a connected device
npm run typecheck  # TypeScript check
npx expo-doctor    # Expo project health check
```

### Design reference

The approved Character dashboard mockup lives at `mockups/character.html`. The remaining screens were implemented directly from the shared visual system instead of one-by-one HTML mockups.

```bash
xdg-open mockups/character.html
```

The default browser in this environment is **Brave Origin**.

---

## 2. Product summary

Peritia is a **proficiency-first life RPG**, not an XP-first habit tracker.

The core loop:

> Open a skill → see the next rank requirements → choose a main quest → complete side quests → earn practice XP → re-assess the metrics → rank up → earn badges.

The character sheet is a dashboard of:

- Eight derived attributes
- Skill levels and ranks
- Metric profiles
- Active main and side quests
- Streaks and badges

### Product principles

1. **Proficiency over streaks.** A level should mean something.
2. **Metrics over vibes.** Each skill has observable dimensions and rubrics.
3. **Practice matters.** Practice XP moves you within a rank.
4. **Rank gates are earned.** You cannot grind past a rank without demonstrating the standard.
5. **One main quest at a time.** Focus is part of the game.
6. **Attributes are summaries.** They are derived from skills and check-ins, not ground directly.
7. **Trust-based with optional evidence.** The app is personal-first.
8. **Local-first.** Your data lives on your device in v1.
9. **No punishment in v1.** No skill decay yet.
10. **Modern RPG, not fantasy clutter.** Premium, restrained, readable.
11. **Start from zero.** A new character owns no skills until the user chooses them.

---

## 3. Locked decisions

### Identity

| Decision | Value |
|---|---|
| App name | **Peritia** |
| Primary tagline | **Prove your proficiency.** |
| Secondary tagline | **Real skills. Real levels.** |
| Meaning | Latin for skill, expertise, proficiency |
| Tone | Modern RPG, premium, calm, focused |
| Visual direction | Dark-first, restrained gamification |

### Platform and audience

| Decision | Value |
|---|---|
| First platform | Android |
| App framework | React Native + Expo |
| Language | TypeScript |
| First audience | Personal use |
| Social features | None in v1 |
| Monetization | None in v1 |
| AI features | None in v1 |
| Accounts | None in v1 |
| Cloud sync | None in v1 |
| Backup | Local JSON export/import |

### Scope

In scope for v1:

- Character dashboard
- Nine skills
- Eight attributes
- Metric profiles
- Initial assessment
- Practice XP
- Rank gates and re-assessment
- Main quest + side quests
- Curated and custom quests
- Badges
- Journal and history
- Finance metric skill
- JSON export/import
- Guitar Riff Trainer: monophonic live pitch, adaptive Follow mode with separate accuracy and speed, data-driven multi-riff library (bundled chart, editable local overrides, custom/recorded riffs), full chart editor, and single-riff JSON import/export

Out of scope for v1:

- Social features
- Leaderboards
- Cloud sync
- Authentication
- AI quest generation
- Skill decay
- Sleep, Nutrition, and Work/Career as full skills
- Public profiles
- Monetization
- Wearables and health-platform integrations
- Web app
- Polyphonic chord recognition and strummed-chord scoring
- MIDI import (charts are bundled and transcribed by hand in v1)

### Technology

| Layer | Choice |
|---|---|
| App framework | Expo SDK 58 + React Native 0.88 |
| Runtime | React 19.3, Hermes, New Architecture |
| Language | TypeScript 6 |
| Navigation | Custom tab + stack state in `App.tsx` (no router library) |
| Local database | `expo-sqlite` — one JSON `AppState` document in `app_state` |
| ORM | None; typed domain model in `src/types.ts` |
| UI state | React Context + hooks (`AppProvider`) |
| Forms | Controlled React Native inputs and a native slider |
| Charts | Custom `react-native-svg` radar chart, progress ring, and heatmap |
| Animation | React Native `Animated` (toast and transitions only) |
| Icons | `lucide-react-native` |
| Fonts | Sora (UI) and Fraunces (display) via `@expo-google-fonts` |
| Haptics | `expo-haptics` |
| Live pitch input | Local Expo native module: Android `AudioRecord` + YIN pitch tracking, on-device only; runtime detection thresholds configurable from Tune mode |
| Reminders | In-app 90-day re-assessment reminders (no push notifications) |
| File export/import | `expo-file-system`, `expo-sharing`, `expo-document-picker` |
| Styling | Custom `StyleSheet` theme tokens in `src/theme.ts` |
| Testing | TypeScript check + `expo-doctor`; focused pure-logic tests (`npm test`, Node test runner + `tsx`); no React Native component test framework |
| Backend | None in v1 |
| Build | Local Expo prebuild + Gradle release build; no EAS dependency |

### Design

| Decision | Value |
|---|---|
| Theme | Dark-first modern RPG |
| Mockup frame | 390 × 844 mobile viewport |
| Mockup stack | Static HTML + shared CSS |
| Implementation | React Native `StyleSheet`, safe-area aware, edge-to-edge dark system bars |
| Typography | Sora for UI, Fraunces for display/rank numerals |
| Background | Obsidian / charcoal |
| Primary accent | Warm gold |
| Secondary accents | Teal, violet, rose |
| Gamification | Subtle glows, progress rings, rank chips |
| Avoid | Cartoon fantasy, heavy textures, noisy gradients |

### Design tokens

```css
--bg: #080b10;
--bg-deep: #05070a;
--surface: #121924;
--surface-2: #17202d;
--border: rgba(255, 255, 255, 0.08);
--border-strong: rgba(255, 255, 255, 0.14);
--text: #f2f5f8;
--muted: #8e9aab;
--faint: #5e6a7a;
--gold: #e9b872;
--gold-2: #f6d9a8;
--gold-deep: #b8863b;
--teal: #5eead4;
--violet: #a78bfa;
--rose: #fb7185;
--green: #34d399;
```

---

## 4. Skills

### Launch roster

Nine skills at launch. All skills are metric-based. Finance is the only continuous metric-driven skill.

| Skill | Category | Type | Metric profile |
|---|---|---|---|
| Guitar | Music | Assessed | Technique, Repertoire, Rhythm, Theory/Improvisation, Performance |
| Harmonica | Music | Assessed | Technique, Tone, Repertoire, Improvisation, Performance |
| Sketching | Creative | Assessed | Line/Form, Perspective, Value/Light, Composition, Finished Work |
| 3D Design | Creative | Assessed | Modeling, Materials, Lighting, Design, Pipeline |
| Language Learning | Knowledge | Assessed | Listening, Speaking, Reading, Writing, Grammar/Vocabulary |
| DSA | Knowledge | Assessed | Problem Solving, Implementation, Complexity, Data Structures, Communication |
| Bodybuilding | Physical | Assessed | Strength, Hypertrophy, Technique, Programming, Consistency |
| Martial Arts | Physical | Assessed | Technique, Sparring, Conditioning, Strategy, Discipline |
| Finance | Life | Continuous | Income, Expenses, Savings, Assets, Passive Income, Debt |

### Skill types

**Assessed skills**

- Have 3–5 metrics.
- Each metric is scored 0–100 using a rubric.
- Overall score is a weighted average.
- Initial assessment establishes the starting level and rank.
- Practice XP raises the displayed level within the current rank.
- The rank ceiling cannot be crossed without a new metric assessment.
- Evidence is optional.

**Continuous metric skills**

- Finance only in v1.
- Metrics are numeric and update from a monthly check-in.
- Level is calculated from the financial score.
- No practice XP is used for Finance.
- Rank gates are minimum metric thresholds.

### Metric rules

- Metrics are **curated defaults + editable**.
- Each metric has a 0–100 score and a rubric.
- Overall skill score = weighted average of metrics.
- Rank gates require **minimum scores in key metrics**, not just a high average.
- This prevents a strong average from hiding a weak area.
- The metric profile and weights can be edited later.

### Assessment and practice model

The accepted model is:

> **Assessment baseline + practice within rank.**

1. **Initial assessment** scores each metric.
2. The weighted score becomes the starting level and rank immediately.
3. **Practice XP** raises the displayed level inside the current rank.
4. Practice cannot push the level past the current rank ceiling (9, 19, 29, … 99).
5. To enter the next rank, the user must meet the **rank gate**:
   - an overall weighted score at or above the next rank’s entry level,
   - minimum scores in the skill’s key metrics,
   - and a completed main-quest demonstration logged as three deliberate attempts.
6. A **rank trial** re-assessment resolves the gate. If every criterion is met, the skill advances exactly one rank.
7. If the gate is not met, the skill stays at its current rank ceiling and the unmet criteria are shown.
8. Re-assessment can also lower the displayed level if the user records a weaker demonstration.
9. Finance uses the same one-rank-at-a-time rule, but its gate is evaluated from the monthly check-in instead of a rank trial.

This lets an already-proficient person start at their true level instead of level 0, while still making practice meaningful.

---

## 5. Progression

### Levels and ranks

- Level range: **0–100**
- Structure: **10 ranks × 10 levels**
- Rank gates occur at **10, 20, 30, 40, 50, 60, 70, 80, 90, and 100**
- Default practice XP: **100 XP per sub-level**
- Side quest XP: **10 easy, 20 medium, 30 hard**
- Main quest XP: **50 XP** plus demonstration progress
- Practice XP is capped at the current rank ceiling; the cap resets only after a successful rank trial
- Rank labels include the overall rank numeral: level 34 is **Skilled IV**, level 90 is **Grandmaster X**
- Character level is the rounded average of the active skill levels; with no active skills it is 0
- XP constants live in `src/logic/progression.ts` and `src/data/quests.ts` and will be tuned after first use

### Generic rank names

| Level | Rank |
|---|---|
| 0–9 | Novice |
| 10–19 | Apprentice |
| 20–29 | Adept |
| 30–39 | Skilled |
| 40–49 | Proficient |
| 50–59 | Advanced |
| 60–69 | Expert |
| 70–79 | Elite |
| 80–89 | Master |
| 90–100 | Grandmaster |

### Rank gates

- A rank gate has three kinds of criteria: overall score, key-metric minimums, and a demonstration.
- The overall target is the next rank’s entry level (`targetRank × 10`).
- Each key metric must reach `min(90, 20 + targetRank × 7)`.
- The demonstration is the skill’s rank-specific demo title, completed as a main quest with **three logged attempts**.
- All criteria must be met before the rank trial passes.
- The rank trial is the resolution step; there is no separate manual claim.
- Optional evidence is a text receipt attached at quest completion. Files are not attached in v1.
- A re-assessment can be done at any time.
- A 90-day re-assessment reminder is optional and shown in-app.

### Decay

- No decay in v1.
- The persisted state keeps assessment and practice dates so per-skill soft decay can be added later.
- Future decay will be per-skill, not global.

### Re-assessment

- Manual, optional, and user-initiated.
- Can confirm the current level, lower it, or promote it by one rank if the higher criteria are met.
- Stored in assessment history with previous and new level/rank.
- Finance does not use re-assessment; its monthly check-in updates the score and gate.

---

## 6. Attributes

Eight attributes. They are **derived summaries**, not directly grindable.

| Attribute | Main sources |
|---|---|
| Strength | Bodybuilding 60%, Martial Arts 40% |
| Endurance | Bodybuilding 50%, Martial Arts 50% |
| Agility | Martial Arts 80%, Bodybuilding 20% |
| Dexterity | Guitar 35%, Harmonica 25%, Sketching 25%, 3D Design 15% |
| Focus | DSA 40%, Language 30%, 3D Design 15%, Guitar 15% |
| Discipline | Quest completion 35%, streak 20%, sleep check-in 15%, nutrition check-in 15%, finance check-in 15% |
| Creativity | Sketching 30%, 3D Design 30%, Guitar 25%, Harmonica 15% |
| Vitality | Sleep check-in 40%, nutrition check-in 30%, Bodybuilding 20%, Martial Arts 10% |

Rules:

- Attributes display as rounded, clamped 0–100 scores in v1.
- The Attributes tab has a small (i) explainer listing each attribute's current value and its exact sources.
- No separate attribute levels in v1.
- Weights are fixed in `src/logic/attributes.ts`; editing UI is deferred.
- Finance is a standalone skill card; it contributes to Discipline through check-in consistency.
- Sleep and nutrition are lightweight daily check-ins in v1, not full skills.
- Discipline inputs: quests completed in the last 30 days (20 completions = 100), current streak (30 days = 100), 14-day average sleep quality and nutrition (×10), and finance check-ins across the last six months.
- Vitality uses the same 14-day sleep and nutrition averages plus Bodybuilding and Martial Arts levels.
- A ninth “Wealth” attribute is a possible future addition, not a v1 decision.

---

## 7. Quests

### Main quest

- One active at a time, globally.
- Generated from the selected skill’s next rank gate.
- Represents the rank-gate demonstration.
- Logged as three deliberate attempts; each attempt increments progress.
- Completing the third attempt marks the demonstration criterion met and awards 50 XP.
- Starting a new main quest replaces the previous one.
- Finance uses its monthly check-in instead of a main quest.

### Side quests

- Multiple active at once, but **hidden by default**.
- Only side quests for skills the user is **working on** are visible. A skill enters focus when it has a baseline assessment, practice progress, a finance check-in, an active quest, or completion history.
- The Quest board has a **My skills / All skills** scope switch. “My skills” is the default; “All skills” is an explicit opt-in.
- Repeatable practice and support tasks.
- Award practice XP.
- Can target a specific skill metric.
- Can be completed without a rank gate.
- 33 curated side quests ship in v1. A fresh character starts with **zero** active side quests.
- Finance side quests are milestones with 0 XP.

### Quest sources

- Curated starter quests.
- Custom user-created quests.

### Cross-skill credit

- Primary skill receives 100% of XP.
- Secondary skills receive 25% of XP.
- Secondary credit is configured per quest or selected at completion.

### Completion flow

1. Open the quest and log the next attempt (multi-step quests) or complete it.
2. Optionally add notes and a text evidence receipt.
3. Award primary XP and 25% secondary XP (floored) where configured.
4. Apply practice XP within the current rank cap.
5. Update the daily streak and evaluate badges.
6. Check whether the rank gate is now ready and offer the rank trial.

### Quest examples

- Guitar: practice scales for 20 minutes.
- Guitar: record three clean takes.
- DSA: solve one unseen problem.
- Bodybuilding: complete a 45-minute push session.
- Language: 20-minute speaking drill.
- Finance: complete the monthly check-in.

---

## 8. Badges

Badges represent **milestones + streaks**.

### Badge categories

- Rank-up badges
- Streak badges: 7, 30, 100 days
- Firsts: first quest, first evidence, first rank-up, first finance check-in
- Cross-skill milestones: 3 skills at level 20, 5 skills at level 40, all eight attributes above 50
- Finance badges: first budget, 3-month emergency fund, 6-month runway, passive income unlocked, 100% FI ratio

### Badge trigger types

- `rank_up`
- `streak`
- `skill_level`
- `quest_count`
- `metric_threshold`
- `attribute_score`
- `custom`

### Implementation

- 22 badges ship in v1 (`src/data/badges.ts`).
- The badge engine runs after each state-changing action.
- Earned badges are stored with an ID, timestamp, and optional skill ID.
- Newly earned badges appear in the toast and in the Badges screen.
- Locked badges remain visible with their requirement.

---

## 9. Finance

Finance is a **continuous metric-driven skill**. It is not career tracking. It tracks financial independence and resilience.

### Metrics

- Monthly income
- Monthly expenses
- Savings rate (derived from income and expenses)
- Net worth (recorded, not weighted in v1)
- Emergency fund months
- Passive income
- Runway years
- Debt-to-income ratio

### Finance score

```text
incomeScore     = min(income / expenses, 1) × 100
savingsScore    = min(savingsRate / 0.40, 1) × 100
emergencyScore  = min(emergencyMonths / 12, 1) × 100
passiveScore    = min(passiveIncome / expenses, 1) × 100
runwayScore     = min(runwayYears / 25, 1) × 100
debtScore       = max(0, 1 - debtToIncome / 0.50) × 100

financeLevel =
  0.15 × incomeScore +
  0.20 × savingsScore +
  0.20 × emergencyScore +
  0.20 × passiveScore +
  0.15 × runwayScore +
  0.10 × debtScore
```

### Finance implementation

- The first monthly check-in sets the Finance level directly from the weighted score.
- Later check-ins can promote at most one rank.
- A check-in above the current rank ceiling is held at the ceiling unless every finance gate criterion is met.
- Gate criteria include the overall score plus rank-specific thresholds: income coverage, savings rate, emergency months, passive-income coverage, runway, and debt-to-income.
- Finance awards no practice XP and has no main quest.
- Currency follows the profile setting (`USD`, `EUR`, `GBP`, `INR`, `JPY`, `AUD`, `CAD`).
- Finance check-ins are stored by month; re-checking the same month updates that month.
- Net worth is captured for history but does not affect the score in v1.

### Finance ranks

| Level | Rank | Gate |
|---|---|---|
| 0–9 | Survival | No stable income, or expenses exceed income |
| 10–19 | Stability | Income covers essentials; tracking started |
| 20–29 | Control | Income ≥ expenses; savings started |
| 30–39 | Buffer | 3-month emergency fund; debt under control |
| 40–49 | Builder | 20%+ savings rate; consistent investing |
| 50–59 | Compounder | 6-month runway; passive income started |
| 60–69 | Optionality | Passive income covers ~25% of expenses |
| 70–79 | Leverage | Passive income covers ~50% |
| 80–89 | Independence | Passive income covers baseline expenses |
| 90–100 | Abundance | 25+ year runway; assets sustain lifestyle indefinitely |

Top ranks use a **creator-entrepreneur archetype**—multiple income streams, owned assets, passive/royalty income, work becoming optional. This is a reference archetype, not a literal net-worth target.

### Finance quests

- Complete the monthly finance check-in.
- Track expenses for 30 days.
- Build a one-month emergency fund.
- Automate a savings transfer.
- Create a side income stream.

### Finance UX rules

- Monthly check-in form.
- Currency is selected during onboarding and can be changed in Settings.
- Financial data is local-only in v1.
- Finance is displayed as a prominent life skill card.
- Finance does not use practice XP.
- Finance rank gates combine the weighted score with rank-specific threshold criteria.

---

## 10. Data model

### Persistence

Peritia uses a **single-document SQLite store**, not normalized tables.

- Database: `peritia.db`.
- Table: `app_state (id INTEGER PRIMARY KEY, json TEXT NOT NULL, updated_at TEXT NOT NULL)`.
- The app reads and writes one JSON document with `id = 1`.
- WAL journaling is enabled.
- State is saved after every successful action through the central `AppProvider`.
- Startup loads the document; a missing or unreadable document sends the user to onboarding.
- Schema evolution is handled by the `version` field and `normalizeImported`, not by table migrations.

### AppState shape

| Field | Purpose |
|---|---|
| `version` | Document version (`1`) |
| `profile` | Name, character title, creation date, onboarding flag, demo flag |
| `settings` | Currency, haptics, re-assessment reminders, Riff Trainer calibration, detection thresholds, active riff, legacy per-riff practice tempos (`riffTempos`, loaded but unused by Follow mode), and Tune mode multi-string/fretboard view |
| `skills` | All nine skill definitions and states with embedded metrics, scores, level, XP, assessment date |
| `activeSkillIds` | Planned v1.1: IDs of the skills the user has chosen to track; empty on a fresh character |
| `activeQuests` | Current main and side quests, including step progress |
| `customQuests` | User-created quest definitions |
| `completions` | Quest completion history, notes, text evidence, XP, demo key |
| `assessments` | Initial, re-assessment, and rank-trial history |
| `riffTakes` | Riff Trainer takes: chart, mode (`follow`, or legacy `learn`/`perform`), accuracy, score, per-note results, XP awarded; Follow takes also store reference tempo, `averageBpm`, `speedPercent`, `wrongAttempts`, `skippedCount`, `missedCount`, `hesitationCount`, and per-note timing/duration fields. Legacy fields stay readable |
| `customRiffs` | Persisted custom riffs and local overrides of bundled charts. Stores full chart metadata (title, artist, source, tuning and open-string MIDI, tempo, time signature, difficulty), notes (start beat, duration, string, fret, derived MIDI, technique, slide endpoints), total beats, and created/updated timestamps. A chart with a bundled ID is a local override; resetting removes it and restores the bundled chart. Normalization drops malformed charts and keeps legacy custom riffs compatible |
| `financeCheckins` | Monthly finance snapshots and computed scores |
| `dailyCheckins` | Sleep, nutrition, mood, and energy by date |
| `nutritionReceipts` | Persisted `nutrition.daily` receipts keyed by `dedupeKey`; corrected versions replace older versions, `recordedAt` resolves out-of-order imports, delete tombstones suppress older upserts, explicitly recorded zeros remain distinct from omitted fields, and `deleted` records are retained |
| `earnedBadges` | Badge ID, earned timestamp, optional skill ID |
| `events` | Activity timeline used by the Journal |
| `streak` | Current streak, longest streak, last active date |
| `metDemoKeys` | Rank-gate demonstrations that have been completed |

### Logical entities

- **Skills and metrics** are embedded in `skills`; curated defaults come from `src/data/skills.ts`.
- **Rank gates** are derived at runtime from the skill state and `metDemoKeys`; they are not stored.
- **`mergeReceipts`** is a pure idempotent merge in `src/logic/nutritionReceipts.ts`, also exposed by `AppProvider`. It replaces corrected `nutrition.daily` records by `dedupeKey`, keeps newest `recordedAt`, accepts `deleted` / `operation: 'delete'` tombstones, and does not shallow-merge corrected payloads. `mergeReceipts` is separate from full-state `importState`, which replaces an entire character.
- **Curated quests** live in `src/data/quests.ts`; custom quests live in `customQuests`.
- **Riffs** are pure data in `src/data/riffCharts.ts` (bundled charts and tuning presets). `src/logic/riffLibrary.ts` provides catalog merging/override resolution, lenient saved-data normalization, strict editor/import validation, bar/beat helpers, and single-riff JSON serialization/parsing. `RiffNote.midi` is derived from the chart's `openStringMidis` and string/fret; legacy charts without `openStringMidis` fall back to their tuning preset then standard tuning.
- **Follow take recordings** are not persisted in `AppState` and have no schema/normalization fields. They are temporary WAV files in the app cache folder `riff-take-recordings/`; `src/logic/riffRecording.ts` provides the cache path, share-friendly file naming, cleanup-name check, and duration/size labels. Saved copies live wherever the player sends them through the Android share sheet.
- **Attributes, character level, rank labels, reminders, and badge eligibility** are derived on render.
- **Recent Nutrition** is derived on render from persisted `nutritionReceipts`; no separate cached totals are stored. Vitality is unchanged.
- **Badge definitions** live in `src/data/badges.ts`; only earned badges are persisted.
- **Evidence** is a text receipt stored on the completion. No files or URIs are attached in v1.

### Export and import

- Export writes the full `AppState` as pretty-printed JSON to `peritia-backup-YYYY-MM-DD.json`.
- Export uses the cache directory and the Android share sheet.
- Import accepts JSON or plain text, validates the document shape, and normalizes missing optional arrays.
- Import replaces the entire character; there is no partial merge.
- Single-riff export writes `peritia-riff-<slug>.json` with `{ format: "peritia.riff", version: 1, exportedAt, chart }` via the Android share sheet. Single-riff import accepts that envelope or a raw chart object, validates metadata and notes, and prompts Replace or Import as copy when the ID already exists. Importing a bundled ID saves a local override unless reset; it does not alter bundled data files.
- Erasing all data clears the SQLite row and returns to onboarding.
- Demo mode can be loaded or reset from Settings; it replaces the current character, so export first.

### Sync readiness

- The document already carries `version` and ISO timestamps on history records.
- Cloud sync is out of scope for v1.
- If sync is added later, the document can be migrated to per-entity tables or per-record documents with `updated_at`, `deleted_at`, and `sync_status`.

### Local-first rules

- SQLite is the source of truth in v1.
- JSON export/import is the backup mechanism.
- No auth, network, or cloud dependency for core flows.
- Evidence stays on-device as text.

---

## 11. Screens

### Implemented screens

| # | Screen | File | Purpose |
|---|---|---|---|
| 1 | Onboarding | `OnboardingScreen.tsx` | Name, currency, fresh or demo character |
| 2 | Attributes (Character tab) | `CharacterScreen.tsx` | Character identity, level, rank, radar, eight derived attributes, and an (i) explainer for how each attribute grows. No skills, quests, or check-ins. |
| 3 | Skill Atlas (Skills tab) | `SkillsScreen.tsx` | Albion-style radial skill tree: category hubs, nine skill nodes, rank pips/progress rings, pan/zoom, selection detail, and roster fallback |
| 4 | Skill detail | `SkillDetailScreen.tsx` | Metrics, rank gate, quests, history, re-assess |
| 5 | Finance detail | `FinanceDetailScreen.tsx` | Finance score, ladder, gate, check-in history |
| 6 | Assessment | `AssessmentScreen.tsx` | Initial assessment, re-assessment, rank trial |
| 7 | Quest board | `QuestBoardScreen.tsx` | Main quest plus side quests scoped to skills in focus, with an All skills opt-in |
| 8 | Quest completion | `QuestCompletionScreen.tsx` | Log attempt, notes, evidence, result |
| 9 | Add quest | `AddQuestScreen.tsx` | Custom side quest with skill, difficulty, secondary credit |
| 10 | Journal | `JournalScreen.tsx` | Heatmap, weekly XP, stats, timeline |
| 11 | Badges | `BadgesScreen.tsx` | Earned and locked badges |
| 12 | More | `MoreScreen.tsx` | Hub for badges, finance, check-ins, settings |
| 13 | Settings | `SettingsScreen.tsx` | Name, currency, haptics, reminders, export/import, demo/reset |
| 14 | Daily check-in | `DailyCheckinScreen.tsx` | Sleep, nutrition, mood, energy |
| 15 | Finance check-in | `FinanceCheckinScreen.tsx` | Monthly finance values and score preview |
| 16 | Riff Trainer | `RiffTrainerScreen.tsx` | Live guitar pitch trainer: mic check, calibration, adaptive Follow mode with optional local WAV take recording and share-sheet save, Tune and Record modes, multi-string fretboard, riff library, note-by-note recorder, separate accuracy/speed results and bar review |
| 17 | Recent Nutrition | `RecentNutritionScreen.tsx` | Recently recorded `nutrition.daily` receipts, source, known + additional numeric fields, units, local dates, explicit zeros, missing (`—`), corrections, tombstones, and no Vitality scoring changes |
| 18 | Riff Chart Editor | `RiffChartEditorScreen.tsx` | Full-screen riff metadata and TAB editor: title, artist, source, tuning presets, tempo, time signature, difficulty, total bars, bar/beat/duration/string/fret notes, slide/legato/bend techniques, slide endpoints, validation, unsaved-change guard, bundled-override and reset guidance |

### Navigation

- Five tabs: Attributes, Skills, Quests, Journal, More.
- The Attributes tab is the first screen and is deliberately limited to the character summary and derived attributes.
- The Skills tab is the Skill Atlas; skill detail remains a stack route above the tabs.
- Side quests are not shown on the Attributes screen. The Quest board defaults to side quests for skills in focus.
- Detail flows are stack routes above the tabs; the Riff Trainer opens a full-screen `riff-editor` route for chart editing and returns to the trainer after saving.
- The stack is custom state in `App.tsx`; there is no router library.
- Android back pops the stack, then returns to the Attributes tab, then exits.
- Full-screen flows are used instead of native modal sheets for reliability.

### Riff Trainer (Guitar)

The Guitar skill exposes a live **Riff Trainer** from its detail screen. It is a monophonic adaptive pitch trainer, not a polyphonic chord recognizer.

- **Chart library:** bundled charts live in `src/data/riffCharts.ts` as data, not as a hardcoded single-chart path. The initial bundled riff is “Ek Haseena Thi” lead line, transcribed by hand from the supplied Soundslice TAB screenshot: 24 bars, 4/4, 100 BPM, 90 notes on the high e, B, and G strings. Rhythm is a practice simplification and the chart tempo is a reference, not a forced grid. Slides accept either endpoint. Future bundled riffs can be added to the bundled chart list; `src/logic/riffLibrary.ts` merges the catalog and resolves active chart IDs safely.
- **Input:** a local Expo native module (`modules/riff-audio`) records with Android `AudioRecord`, detects pitch with YIN, waits for stable pitch frames after each onset, segments notes, and emits Expo note-start and note-end events. Audio is processed on-device and never uploaded. During Follow mode the same mic stream can also be written to a temporary local WAV without opening a second recorder, so pitch detection and scoring are unchanged.
- **Follow mode:** the main trainer mode replaced the timed Learn and Perform grids. There is no falling-note timeline, count-in, auto-miss, or fixed tempo grid. The tab waits on the current note and listens to the player's pace. Each detected monophonic note is aligned against the current tab note or one of the next six notes (`FOLLOW_LOOKAHEAD_NOTES = 6`): a match advances the cursor, matching a later note marks the intervening notes skipped, and a wrong pitch is recorded as a wrong attempt without advancing the cursor, so the player can retry the same note. Silence and long pauses do nothing. Slides accept either endpoint, and repeated pitches match the first available note.
- **Accuracy and speed are separate:** accuracy is matched notes divided by total chart notes. Slow, clean playing stays at 100% accuracy. Speed comes from matched transitions: `60,000 × tab beat delta / onset interval`, stored per note with interval, beat distance, and local BPM, then weighted per bar and overall. Intervals slower than `FOLLOW_MAX_BEAT_MS` (2100 ms per beat) are treated as pauses and excluded from tempo. Speed is displayed as average BPM and as a percentage of the chart's reference tempo.
- **Hesitation detection:** a transition is flagged as a hesitation when it exceeds the median of the last four recent local BPMs × 1.6 + 120 ms. Hesitation time is stored per note and counted per bar. Native `onNoteEnd` durations attach to matched hits and wrong attempts without changing scoring.
- **Follow controls and tab feedback:** the live screen shows the current note (note name, string, fret, bar/beat, technique), the current bar plus next bar in a waiting TAB strip, live accuracy and speed, heard-vs-expected pitch feedback, and a `REC AUDIO` indicator while the take is being captured. Controls are **Hear** (reference tone), **Skip** (marks the current note skipped and starts the next timing gap fresh), **Restart bar** (clears that bar's results and wrong attempts and returns the cursor to its first note while keeping earlier bars), and **Finish** (always available; unplayed notes become missed). Leaving mid-take offers Keep playing, Discard, or Finish. The player can also try a wrong pitch and retry the same note.
- **Follow results:** separate accuracy and average BPM/the reference-tempo percentage rings, matched/skipped/missed/wrong-pitch/slow-spot counts, XP card, a **Take recording** card, a focus list of unplayed, skipped, wrong-pitch, or hesitant notes with heard notes and extra hesitation time, and a bar-by-bar colored TAB review with matched/skipped/missed cells, per-bar BPM, slow bars, and wrong-pitch counts. Play again restarts Follow mode.
- **Follow take recording:** Follow mode captures mic audio as an uncompressed WAV (mono, 44.1 kHz, 16-bit) in the app cache under `riff-take-recordings/` while the existing scoring, take save, and daily XP run unchanged. When the take finishes, Results shows the recording duration/size and offers **Save recording** or **Discard**. Save opens the Android share sheet for the WAV so the player can choose Files/Downloads or another app; Peritia keeps no in-app recording library. Discard deletes the temp file. Unsaved recordings are deleted when leaving Results, discarding/abandoning Follow, or unmounting the trainer; stale `Peritia - <title> - <timestamp>.wav` files in the dedicated cache folder are cleaned when the trainer mounts. Recording start/finalize/write failure does not block Follow scoring; Results shows "No recording for this take" instead. Only `RECORD_AUDIO` is used and nothing is uploaded.
- **Tune mode:** a separate trainer mode with a live six-string fretboard. The player selects one string, or enables multi-string dots and selects several, and the detected pitch appears as a dot at each selected string's fret with the note name, position, cents, frequency, confidence, and input level. The reference tone, open-string MIDI, and fret dots follow the active chart's tuning; the screen shows the tuning label. A **Hold** control freezes the current note while settings are adjusted. The displayed note only switches after a new pitch persists, so transient noise does not make it flicker. The fretboard defaults to 0–24 and supports presets plus a custom start/end range. Detection controls cover input sensitivity (noise gate), minimum confidence, pitch tolerance, stable frames, and frequency range; settings persist and apply to Follow and Record mode.
- **Riff library:** `buildRiffLibrary(customRiffs)` merges bundled charts with persisted custom riffs and bundled-ID overrides, marking each item as bundled, bundled-and-edited, or custom. The active riff is selectable from the lobby, shown in the hero and Guitar skill detail card, and remembered across sessions. Each riff row offers **Edit**, **Export**, and **Delete** for custom riffs or **Reset** for a bundled override; bundled charts cannot be deleted. The library also offers **New riff** (editor), **Import JSON**, and **Record a riff from mic**. Deleting a custom riff or resetting an override leaves existing takes readable because `RiffTake` stores its own `chartId` and `chartTitle` snapshot.
- **Full chart editor:** the `riff-editor` screen edits metadata (title, artist, source, tuning label plus Standard/Drop D/Eb Standard/D Standard/Open G/DADGAD presets, tempo 30–200 BPM, time signature numerator and denominator, difficulty) and notes (bar, beat, duration in beats, string 1–6, fret 0–24, technique none/slide/legato/bend, optional slide-from/slide-to frets). Note MIDI is derived from the tuning's open-string MIDI plus the fret, and Follow mode uses the chart's tuning and time signature for pitch matching, lookahead, and bar calculations. Notes are filtered by bar so long charts stay manageable; invalid or out-of-range bar values stay visible for correction. Validation blocks empty titles, empty note lists, bad values, and lengths shorter than the last note, with an error list and toast. Leaving with unsaved changes asks for confirmation. Editing a bundled chart saves a local override in `customRiffs`; Reset restores the default bundled chart. Imported charts with custom `openStringMidis` are preserved.
- **Record a riff:** open the recorder from the library, play notes one at a time into the mic, pause/resume capture, undo or delete individual notes, name the riff, set 60–180 BPM, and save it to the library. Each note is auto-placed at its lowest available fret in standard tuning and the riff uses one note per beat; saved recordings can then be edited in the full chart editor to adjust tuning, string/fret placement, rhythm, or metadata.
- **Calibration:** `settings.riffCalibrationMs` compensates for Android input latency. Default 80 ms; adjustable in 10 ms steps from the trainer lobby.
- **XP and legacy takes:** Follow mode awards 15 XP once per active chart ID per day and writes a Journal event with accuracy, speed, matched notes, and wrong-pitch count; takes count toward weekly XP and active days. Editing metadata or overriding a bundled chart keeps the same chart ID, so daily XP and history remain attached to it; importing with a new ID starts a separate daily claim. Legacy Learn and Perform takes remain readable in history with their old labels, timed fields, and XP semantics (10 Learn / 15 Perform), but the timed modes are no longer offered. `settings.riffTempos` and the old timed helpers stay loadable for backward compatibility.
- **No automatic certification:** riff takes are practice evidence only. Rank changes still require a metric re-assessment or rank trial.

Current limits:

- One bundled chart is shipped in v1 data; the library and editor are data-driven for more bundled riffs, and single-riff JSON is the interchange format. MIDI and MusicXML import are not implemented.
- Tuning presets cover six common tunings plus a custom label; arbitrary per-string open-string MIDI values imported from JSON are preserved and editable through JSON/re-export, not through individual per-string fields in the editor UI.
- Monophonic single-note lines only; Follow's first version assumes one note at a time, and strummed chords/polyphony are deferred.
- The pitch matcher requires exact semitones (with slide endpoints accepted). Bends and vibrato are not scored; wrong pitches keep the cursor on the expected note.
- Alignment looks ahead six notes; a skipped note further ahead is treated as a wrong pitch until its place in the tab is reached.
- Follow speed depends on native note segmentation and calibration, and repeated pitches match the first available note rather than a later duplicate.
- The chart rhythm is a practice simplification, not a note-for-note transcription of the recording.
- The mic recorder still captures one note per beat and auto-places notes at the lowest available fret in standard tuning; the full editor can subsequently adjust exact string/fret, rhythm/duration, techniques, and metadata.
- Follow take recording is Android-only (matching `riff-audio`), uncompressed WAV (~5.3 MB/min), and captures everything the mic hears, including reference tones played with Hear. There is no in-app recordings list and no M4A/AAC encoding; saving relies on the Android share sheet target chosen by the player.

### Mockup status

| Screen | Status |
|---|---|
| Character dashboard | `mockups/character.html` built and approved |
| All other screens | Implemented directly from the shared design system |

The per-screen HTML mockup gate was superseded after the Character mockup was approved. `mockups/styles.css` remains a design reference only.

---

## 12. Build plan

### Phase status

| Phase | Status | Notes |
|---|---|---|
| 0 — Design lock | Complete | README, approved Character mockup, tokens, seed data |
| 1 — App shell | Complete | Expo 58, custom navigation, theme, SQLite document store, nine skills |
| 2 — Character and skills | Complete | Dashboard, skills list, detail, attributes, radar, rings |
| 3 — Metric progression | Complete | Assessments, practice XP cap, rank gates, rank trials, history |
| 4 — Quests | Complete | Generated main quest, curated/custom side quests, secondary credit, completion flow |
| 5 — Finance | Complete | Monthly check-in, score, ladder, gates, finance quests |
| 6 — History and backup | Complete | Journal, heatmap, badges, export/import, in-app reminders |
| 7 — Polish | Complete | Haptics, empty states, toasts, loading, Android back handling |
| 8 — Release build | Complete | Signed standalone APK built; on-device smoke test pending |
| 9 — Riff Trainer | Complete | Live mic trainer, 90-note bundled chart, adaptive Follow mode with separate accuracy/speed; tested on a Pixel 9a. Timed Learn/Perform replaced and kept only as readable legacy takes. Multi-riff library, full chart editor, bundled local overrides with reset, and single-riff JSON import/export added on top of the same catalog |

### Release build (Android)

Prerequisites:

- Expo SDK 58 / React Native 0.88.1 / Hermes / New Architecture
- JDK 21
- Android SDK Platform 37 and Build Tools 37.0.0
- NDK `27.1.12297006`
- CMake `3.22.1`

Commands:

```bash
npx expo prebuild --platform android --no-install
npm run android:release
```

Artifacts:

```text
dist/Peritia-1.0.0.apk
dist/Peritia-1.0.0.apk.sha256
android/app/build/outputs/apk/release/app-release.apk
```

`dist/Peritia-1.0.0.apk` is the stable copy for sideloading.

Build configuration:

| Item | Value |
|---|---|
| Package ID | `com.peritia.app` |
| Version | `1.0.0` (`versionCode` 1) |
| Min SDK | 24 |
| Target SDK | 36 |
| Compile SDK | 37 |
| ABIs | `arm64-v8a`, `armeabi-v7a`, `x86`, `x86_64` |
| Signing | Local debug keystore via `signingConfigs.debug` |
| Distribution | Personal sideload; not Play Store ready |

The release build is signed with the local debug keystore so it is installable on a personal device. A Play Store release will need a dedicated upload keystore and a new version code.

Install when a device is connected:

```bash
adb install -r dist/Peritia-1.0.0.apk
```

If installing directly on the phone, enable “Install unknown apps” for the file manager or browser used to open the APK.

Verify the artifact:

```bash
$ANDROID_HOME/build-tools/37.0.0/apksigner verify --print-certs \
  dist/Peritia-1.0.0.apk
$ANDROID_HOME/build-tools/37.0.0/zipalign -c -v 4 dist/Peritia-1.0.0.apk
sha256sum -c dist/Peritia-1.0.0.apk.sha256
```

### Build status

- TypeScript: `npx tsc --noEmit` passes.
- Tests: `npm test` passes 48/48 focused pure-logic and saved-data compatibility tests, including riff library merge/override, validation, JSON import/export, alternate tuning pitch matching, meter/bar helpers, Follow recording path/naming/cleanup/label helpers, and legacy state/backup compatibility.
- Follow take recording native module: `:riff-audio:compileDebugKotlin` passes after adding same-stream WAV capture; JS typecheck passes. On-device recording/save-flow verification remains pending until installed on a device.
- Expo health: `npx expo-doctor` currently reports 19/20 checks with 7 pre-existing dependency version mismatches (one `expo` minor and six patch-level Expo SDK 58 packages); no project-code check fails. Earlier release checks passed 20/20 before those dependency versions drifted.
- Prebuild: Android project generated successfully.
- Release APK: rebuilt successfully on 2026-12-22 in 1m 20s incremental (`npm run android:release`; initial full build was 2026-11-22 in 30m 44s). Stable `dist/Peritia-1.0.0.apk` refreshed from this build.
- APK size: 85,231,393 bytes (~81.3 MiB).
- Signature: APK Signature Scheme v2, debug certificate (`CN=Android Debug`).
- Package check: `com.peritia.app`, version `1.0.0` (`versionCode` 1), min SDK 24, target SDK 36, compile SDK 37.
- Alignment: `zipalign` verification passes.
- ABI coverage: ARM64, ARMv7, x86, and x86_64 native libraries present.
- SHA-256: `beb565ce0f9162619a59a5929d3aff3f1ee53f7e8d5f963cde3706f55b902328`.
- Debug APK with Riff Trainer: **built successfully** on 2026-11-25 (`:app:assembleDebug`, 1m 35s incremental). The local `riff-audio` Expo module is autolinked and its Kotlin/`AudioRecord`/YIN code compiles into the APK. Artifact: `android/app/build/outputs/apk/debug/app-debug.apk` (debug builds load JS from Metro; use `npm run android` when testing).
- Tune mode / library build: `:riff-audio:compileDebugKotlin` and `:app:assembleDebug` pass after adding the runtime `configure` function, multi-string Tune mode, riff library, and note-by-note recorder. The debug APK was rebuilt on 2026-11-27; Tune live pitch detection was re-verified on-device with the 2026-12-22 build, while multi-string dots and the recorder remain pending on-device verification.
- Metro bundle: `npx expo export --platform android` succeeds (2,986 modules, 4.8 MB Hermes bundle), confirming the trainer screen and native-module wrapper resolve at runtime.
- Riff Trainer chart: 90 notes across the high e, B, and G strings; bar 20 corrected to four G-string notes and bar 23 corrected to B7→B5.
- Follow-mode release APK: rebuilt successfully on 2026-12-22 (`npm run android:release`) and installed over the existing app with saved data preserved.
- Follow mode on-device test: **passed on a Pixel 9a** (Android 17, 1080×2424) on 2026-12-22 using the release APK and host-speaker test tones.
  - Lobby and compatibility: the trainer lobby showed the Follow mode card and calibration controls, and the three existing Learn/Perform takes remained readable with their legacy labels and fields.
  - Live Follow screen: showed the current note (note name, string, fret, bar/beat, technique), waiting TAB strip, separate accuracy and speed readouts, heard-vs-expected wrong-pitch feedback, and Hear/Skip/Restart bar/Finish controls.
  - Matching and lookahead: host-speaker tones produced matched notes, a wrong pitch kept the cursor on the expected note, and matching a later note inside the 6-note lookahead recorded the intervening note as skipped.
  - Pauses and timing: a 9-second silence was ignored by speed, and a 41 BPM slow run still reported separate accuracy and speed without changing accuracy.
  - Controls: Restart bar cleared bar 2 results and wrong attempts and returned the cursor to bar 2 beat 1; manual Skip advanced the cursor and counted a skip; the leave prompt offered Keep playing/Discard/Finish and Keep playing returned to the take.
  - Results and history: Finish saved the take and showed separate accuracy and average BPM rings, matched/skipped/missed/wrong-pitch/slow-spot chips, a focus list with heard notes and hesitation, bar-by-bar colored TAB review with per-bar BPM/wrong counts, the daily-XP-already-claimed state, and a recent `Follow · N% accuracy` entry.
  - Tune check: Tune mode still detected a host-speaker G5 at 100% sink volume; quiet ambient input can produce stray low-pitch detections, so on-device testing used loud clean tones.
  - Test input was host-speaker tones rather than a real guitar; a play-through with an actual guitar is still recommended.
- Legacy timed-mode on-device test: **passed on a Pixel 9a** (Android 17, 1080×2424) on 2026-11-26 (before Learn/Perform were replaced by Follow mode). The debug APK installed, the mic permission was granted, and Metro loaded the trainer over `adb reverse`.
  - Superseded: the Learn/Perform timed modes, count-in, and hit-line grading described below are no longer offered; legacy takes remain readable.
  - Input check: level meter tracked host-speaker tones; E4 (test tone) and G5 (784 Hz) were detected and cleared when the tone stopped.
  - Learn mode: G5 advanced the first note, G5 was rejected with a WRONG judgement when F#5 was expected, Hear played a 3-second reference tone, and Skip advanced the chart.
  - Learn completion: the remaining notes were skipped to reach results; the take saved with pitch accuracy, note review, a +10 XP toast, and “+10 XP to Guitar”.
  - Perform mode: the four-beat count-in showed 3→2→1, the line started on beat one, and a synchronized eight-note phrase produced three pitch matches with late timing (pitch 3%, timing 1%).
  - Timing calibration check: raising input calibration to 160 ms made the same phrase score 6 PERFECT (pitch 7%, timing 6%, best streak 5), confirming the good/perfect grading path. Calibration was reset to the 80 ms default afterward.
  - Daily XP cap: later takes saved with “Daily XP already claimed” and 0 XP; the Journal showed the Learn event with +10 XP, 10 XP for the week, and a 1-day streak.
  - Calibration: 80→90→80 ms with the +/− controls, persisted as “Settings updated.”
  - Results: Play again restarted the count-in; quitting mid-run returned to the lobby with the mic still on. Recent takes and “Personal best · 2” appeared in both the lobby and the Guitar detail screen.
  - Test input was host-speaker tones rather than a real guitar; a play-through with an actual guitar is still recommended.
- Legacy timed-mode results copy: pitch-matched notes that fall outside the good timing window were shown as “pitches matched” rather than “notes hit”; Follow mode replaced this with its separate accuracy/speed results.
- Multi-riff/editor release APK: rebuilt successfully on 2026-12-22 (`npm run android:release`) and installed over the existing app with saved data preserved (`adb install -r`, success). Artifact: `android/app/build/outputs/apk/release/app-release.apk`; stable copy `dist/Peritia-1.0.0.apk` refreshed with matching `.sha256`.
- Multi-riff library/editor on-device test: **passed on a Pixel 9a** (Android 17, 1080×2424) on 2026-12-22 using the release APK.
  - Guitar detail card: showed the dynamic active riff prompt and all 11 existing takes (`best 100`) instead of filtering to a hardcoded chart ID; prior takes remained readable.
  - Lobby library: showed the bundled riff row with Edit/Export and the New riff, Import JSON, and Record actions; TUNING reflected the active chart.
  - Bundled override/reset: editing the bundled chart showed the local-override notice and full metadata/note editor; selecting the Drop D preset, saving, and returning showed `Bundled · edited`, a Reset action, `Drop D (D A D G B e)` tuning, and the override toast. Reset confirmed and restored the bundled chart and standard tuning.
  - New riff/editor validation: the New riff route opened with empty metadata and bar-filtered notes; adding a note and saving with no title displayed the validation list and toast (`Title is required.`). Entering `Test Riff` and saving added an active Custom riff. Pressing back after an edit showed the Discard changes? guard with Keep editing/Discard.
  - Export: the custom riff Export action opened the Android share sheet with `peritia-riff-test-riff.json`.
  - Import/collision/cleanup: importing a pushed `peritia.riff` file from Downloads added a custom `Device Import Riff` (Drop D, 3/4, 2 notes) and made it active; re-importing the same file showed the existing-ID prompt with Cancel/Import as copy/Replace, and Import as copy created `Device Import Riff (copy)`. Deleting active custom riffs fell back safely to the bundled chart; the test riffs and pushed file were removed afterward, restoring the library to one bundled riff with saved takes intact.
  - This run used adb/UI automation for library, editor, override/reset, validation, export sheet, and file-picker import; real-guitar audio playback was not part of this pass.
- `dist/Peritia-1.0.0.apk` was refreshed from the 2026-12-22 release build; rebuild before sideloading any later source changes.
- On-device smoke test: Riff Trainer Follow mode and multi-riff library/editor/import-export flows verified; the broader app smoke test remains pending.

### MVP acceptance criteria

- Character with eight derived attributes — implemented.
- Nine skills with level, rank, and metric progress — implemented.
- Initial metric assessment establishes a true starting rank — implemented.
- Side quest awards practice XP within the rank cap — implemented.
- Rank criteria and rank trial promote one rank — implemented.
- Main quest and side quests can be added — implemented.
- Finance check-in updates the Finance level and gate — implemented.
- Badges can be earned — implemented.
- JSON export and import — implemented.
- Re-assessment can adjust level or rank — implemented.
- Riff Trainer flow verified on an Android device — complete; broader full-flow verification pending.

---

## 13. Decision log

> Append-only. Do not delete rows. Mark superseded decisions clearly.

| Date | Decision | Status | Notes |
|---|---|---|---|
| 2026-11-22 | Build a personal life-RPG skill tracker | Accepted | Core product concept |
| 2026-11-22 | Consider Flutter/Dart first | Superseded | User is familiar with JS/TS; React Native chosen |
| 2026-11-22 | Use React Native + Expo + TypeScript | Accepted | Best fit for existing JS/TS experience |
| 2026-11-22 | Android-first platform | Accepted | iOS later |
| 2026-11-22 | Personal use for v1 | Accepted | No public onboarding, social, or monetization |
| 2026-11-22 | Local-first data with JSON export/import | Accepted | No accounts or cloud in v1 |
| 2026-11-22 | No social features in v1 | Accepted | Solo experience |
| 2026-11-22 | No monetization in v1 | Accepted | Validate the core loop first |
| 2026-11-22 | No AI features in v1 | Accepted | Keep the core deterministic and cheap |
| 2026-11-22 | Modern RPG visual direction | Accepted | Dark-first, premium, restrained |
| 2026-11-22 | Eight attributes: Strength, Endurance, Agility, Dexterity, Focus, Discipline, Creativity, Vitality | Accepted | Derived summaries, not directly grindable |
| 2026-11-22 | Skills-first stats architecture | Accepted | Attributes derive from skills and check-ins |
| 2026-11-22 | 0–100 levels with 10 ranks × 10 levels | Accepted | Rank gates at each ten-level boundary |
| 2026-11-22 | Rank gates require criteria + optional evidence | Accepted | Trust-based |
| 2026-11-22 | Optional re-test, no decay in v1 | Accepted | Soft decay later, per skill |
| 2026-11-22 | One main quest + side quests | Accepted | Focus mechanic |
| 2026-11-22 | Curated + custom quests | Accepted | Starter content plus personal quests |
| 2026-11-22 | Primary + secondary skill credit | Accepted | Primary 100%, secondary 25% |
| 2026-11-22 | Badges represent milestones + streaks | Accepted | Rank-ups, firsts, consistency, long-term goals |
| 2026-11-22 | Nine launch skills: eight listed skills + Finance | Accepted | Guitar, Harmonica, Sketching, 3D Design, Language, DSA, Bodybuilding, Martial Arts, Finance |
| 2026-11-22 | Initial model: one 0–100 level + criteria | Superseded | Replaced by all-skills metric profiles |
| 2026-11-22 | All skills are metric-based | Accepted | Each skill has 3–5 metrics and rubrics |
| 2026-11-22 | Metric profiles: curated defaults + editable | Accepted | 3–5 metrics per skill |
| 2026-11-22 | Overall skill score: weighted average + minimum gates | Accepted | Prevents a high average from hiding weak areas |
| 2026-11-22 | Progression: assessment baseline + practice XP within rank | Accepted | Re-assess to cross rank gates |
| 2026-11-22 | Finance is continuous metric-driven | Accepted | Monthly check-in; no practice XP |
| 2026-11-22 | Finance only life skill in v1 | Accepted | Sleep, Nutrition, Work/Career deferred to v1.1 |
| 2026-11-22 | App name: Peritia | Accepted | Tagline: “Prove your proficiency.” |
| 2026-11-22 | HTML mockups before app implementation | Accepted | One screen at a time, opened in browser for review |
| 2026-11-22 | Use static HTML + shared CSS for mockups | Accepted | No framework in mockups |
| 2026-11-22 | Mockup design system: dark-first modern RPG | Accepted | Sora + Fraunces; gold, teal, violet, rose accents |
| 2026-11-22 | Character dashboard mockup built | Accepted | `mockups/character.html`; awaiting user review |
| 2026-11-22 | README is the project source of truth | Accepted | Append future decisions here |
| 2026-11-22 | Character dashboard mockup approved | Accepted | Visual direction locked from `mockups/character.html` |
| 2026-11-22 | Per-screen HTML mockup gate superseded | Superseded | Remaining screens implemented directly from the shared design system after Character approval |
| 2026-11-22 | Custom tab + stack navigation | Accepted | Replaces Expo Router; implemented in `App.tsx` with Android back handling |
| 2026-11-22 | SQLite single JSON document store | Accepted | Replaces Drizzle/normalized tables; table `app_state` holds one `AppState` document |
| 2026-11-22 | React Context state container | Accepted | Replaces Zustand; central `AppProvider` owns actions and persistence |
| 2026-11-22 | Controlled native inputs | Accepted | Replaces React Hook Form + Zod; custom validation and slider controls |
| 2026-11-22 | Custom SVG charts | Accepted | Replaces Victory/gifted-charts; radar, ring, and heatmap built with `react-native-svg` |
| 2026-11-22 | Custom `StyleSheet` theme | Accepted | Replaces NativeWind/Unistyles consideration; tokens live in `src/theme.ts` |
| 2026-11-22 | Demo character on first launch | Accepted | Fresh or seeded demo profile; demo is marked and resettable in Settings |
| 2026-11-22 | Main quests are generated demonstrations | Accepted | One active globally; three logged attempts satisfy the demonstration criterion |
| 2026-11-22 | Practice XP capped at rank ceiling | Accepted | 100 XP per sub-level; assessments and finance check-ins promote at most one rank |
| 2026-11-22 | Rank label includes overall numeral | Accepted | Level 34 = “Skilled IV”; level 90 = “Grandmaster X” |
| 2026-11-22 | Character level is average of nine skills | Superseded | Replaced by active-skill average after fresh-profile skill selection |
| 2026-11-22 | Character level averages active skills | Accepted | Rounded mean of selected skills; 0 when no skills are active |
| 2026-11-22 | Finance uses weighted metrics + rank thresholds | Accepted | Six weighted scores; first check-in sets level; later check-ins respect gates |
| 2026-11-22 | In-app re-assessment reminders | Accepted | 90-day cadence; no push notifications or `expo-notifications` dependency |
| 2026-11-22 | UI stack: Sora, Fraunces, Lucide, haptics | Accepted | Fonts, icon map, expo-haptics, sharing, document picker, slider |
| 2026-11-22 | Android package `com.peritia.app` | Accepted | Version `1.0.0`, `versionCode` 1 |
| 2026-11-22 | Local debug keystore for release | Accepted | Personal sideload build; Play Store upload keystore still required later |
| 2026-11-22 | Pin NDK 27.1.12297006 and CMake 3.22.1 | Accepted | Required for the RN 0.88 New Architecture native build |
| 2026-11-22 | Edge-to-edge is always on in SDK 58 | Accepted | Removed deprecated `edgeToEdgeEnabled` and `androidNavigationBar` config; added `expo-system-ui` |
| 2026-11-22 | Android release APK built and verified | Accepted | `dist/Peritia-1.0.0.apk`; debug-signed, 85,044,677 bytes, SHA-256 `405666da…7cb6d` |
| 2026-11-22 | Fresh characters start with zero active skills | Accepted | User selects skills during onboarding; no implicit nine-skill roster |
| 2026-11-22 | Hide Skills tab when no skills are active | Accepted | Tab appears after the first skill is selected; Character shows a selection CTA |
| 2026-11-22 | Skill Atlas is display-only | Accepted | Albion-style radial map planned for v1.2; no unlock, respec, or new XP mechanics |
| 2026-11-22 | Albion Destiny Board is a layout reference only | Accepted | Research notes in section 15; no assets or mechanics copied |
| 2026-11-22 | Backlog section added to README | Accepted | Bugs and future features tracked with IDs, expected behavior, and acceptance criteria |
| 2026-11-25 | Guitar Riff Trainer scoped as monophonic pitch + timing | Accepted | No polyphonic chord recognition in v1; one note at a time with a live mic |
| 2026-11-25 | Live audio uses a local Expo native module | Accepted | Android `AudioRecord` + YIN in `modules/riff-audio`; no cloud audio and no extra JS audio dependency |
| 2026-11-25 | First chart transcribed from the supplied Soundslice screenshot | Accepted | “Ek Haseena Thi” lead line, 24 bars, 90 notes, high e/B/G, 100 BPM; MIDI export was unavailable |
| 2026-11-25 | Riff charts use a steady one-attack-per-beat grid | Accepted | Keeps timing measurable; the original performance is freer than the trainer grid |
| 2026-11-25 | Riff Trainer awards practice XP only | Superseded | Legacy XP: 10 Learn / 15 Perform once per chart per day; replaced by Follow mode's 15 XP once per chart per day. Takes still never certify a rank |
| 2026-11-25 | Riff Trainer renders only the strings used by the chart | Accepted | Three lanes for the first chart; the lane renderer expands to six strings |
| 2026-11-25 | Riff timing accuracy is diluted by missed notes | Superseded | Legacy timed takes only; Follow mode reports accuracy and speed separately from matched transitions |
| 2026-11-25 | Riff note onsets wait for stable pitch frames | Accepted | Avoids committing to noisy pick transients; the original attack timestamp is preserved |
| 2026-11-26 | Riff Trainer device-tested on a Pixel 9a | Verified | Debug APK installed; mic, Learn, Perform, count-in, calibration, results, daily XP cap, and Journal integration passed. Covered the legacy timed modes later replaced by Follow mode |
| 2026-11-26 | Perform results report “pitches matched” | Superseded | Legacy timed Perform results only; Follow results are generated by adaptive note alignment |
| 2026-11-27 | Riff Trainer tiles flash on correct hits | Superseded | Legacy Learn/Perform hit-line tiles; Follow mode shows a waiting TAB strip with played/skipped/missed states instead |
| 2026-11-27 | Riff Trainer Tune mode added | Accepted | Third mode opens a live six-string fretboard with manual string selection, note name/position/cents readout, 0–24 default range with presets and custom start/end |
| 2026-11-27 | Riff detection thresholds are runtime-configurable | Accepted | Native `riff-audio` module exposes noise gate, confidence, stability frames, pitch tolerance, and frequency range; settings persist in `AppState.settings` and apply on-device |
| 2026-11-27 | Tune mode stability pass | Accepted | Fixed-height readouts and status area, pitch-switch hysteresis, and a Hold control to freeze the note keep the screen still while adjusting settings |
| 2026-11-27 | Tune mode multi-string dots | Accepted | A multi-string toggle allows several selected strings; one dot is drawn per selected string at the detected pitch's fret |
| 2026-11-27 | Custom riff library and recorder | Accepted | Bundled and custom riffs share one library; the active riff persists in settings. A custom riff is recorded note by note from the live mic, one note per beat, auto-placed at the lowest available fret, with pause/undo/delete, title, and tempo controls |
| 2026-12-05 | Attributes-first dashboard | Accepted | The first screen shows identity, level, rank, radar, and the eight derived attributes only. Skills, quests, and check-ins were removed from it; a small (i) opens a growth explainer |
| 2026-12-05 | Side quests are opt-in and skill-scoped | Accepted | Side quests are hidden by default. Only skills in focus surface them; the Quest board defaults to My skills and offers an All skills switch. Fresh characters start with zero active side quests |
| 2026-12-05 | Skill Atlas implemented as the Skills tab | Accepted | Albion-style radial board with category hubs, progress rings, rank-trial markers, pan, zoom controls, selection detail, and a roster fallback. Display-only; no unlock or respec mechanics |
| 2026-12-10 | FitBook read-only nutrition receipt adapter | Accepted | `src/logic/fitBookImport.ts` ports FitBook `mealAwareFieldExpr`, unit conversion, schema-v61 nutrition fields, local-day grouping, and `nutrition.daily` receipts. Verified against synthetic FitBook-shaped SQLite. Persistence, merge, UI, shadow scoring, and Vitality integration remain open |
| 2026-12-10 | Phase 1 persisted nutrition receipts + recent display | Accepted | Added backward-compatible `nutritionReceipts`, pure `mergeReceipts`, `AppProvider.mergeReceipts`, `RecentNutritionScreen`, source `dedupeKey`, `recordedAt`, `sourceApp`, `localDate`, `payload`, `sourceRecordIds`, `provenance`, corrections, tombstones, omitted-vs-zero preservation, 14-day recency, tests. No Vitality or rank-gate scoring changed; automatic source sync not added |
| 2026-12-22 | Riff Trainer Learn mode runs on a timed grid | Superseded | Superseded later the same day by adaptive Follow mode below; both timed Learn/Perform modes and practice-tempo scoring were replaced. Kept here because legacy takes and `riffTempos` remain loadable |
| 2026-12-22 | Riff Trainer replaces timed Learn/Perform with adaptive Follow mode | Accepted | One free-time Follow mode waits on each tab note; no falling-note timeline, count-in, auto-miss, or fixed tempo grid. Tune and Record remain. Monophonic-first scope; legacy `learn`/`perform` takes and `settings.riffTempos` stay readable |
| 2026-12-22 | Follow mode aligns notes against tab order | Accepted | Current note or 6-note lookahead; matching ahead marks intervening notes skipped; wrong pitch records `wrongAttempts` without advancing; silence/pauses do nothing; slide endpoints accepted; Finish marks remaining notes missed |
| 2026-12-22 | Follow mode reports accuracy and speed separately | Accepted | Accuracy = matched / total notes. Speed = local BPM from tab beat delta / onset interval, weighted per bar and overall; pauses slower than 2100 ms per beat are ignored; hesitation = > median(last 4 local BPMs) × 1.6 + 120 ms; slow clean playing stays at 100% accuracy |
| 2026-12-22 | Follow mode controls, bar review, and XP | Accepted | Hear, Skip (resets timing anchor), Restart bar (clears that bar's results and wrong attempts), Finish, and leave prompt (Keep playing/Discard/Finish); results show separate accuracy/BPM rings, focus list, and bar-by-bar TAB review; 15 XP once per chart per day; Journal records accuracy/speed/notes |
| 2026-12-22 | Follow mode device-tested on a Pixel 9a | Verified | Release APK installed over existing data; verified lobby/legacy takes, live accuracy/speed, wrong-pitch retention with heard/expected, 6-note skip-ahead, pause exclusion, Restart bar, manual Skip, leave prompt, Finish/results, focus list, bar-by-bar TAB review, daily XP state, and Tune tone detection using host-speaker tones; real-guitar play-through still recommended |
| 2026-12-22 | Data-driven multi-riff library with bundled overrides | Accepted | `buildRiffLibrary(customRiffs)` merges bundled `RIFF_CHARTS` with persisted overrides and custom riffs, keeping bundle order and marking bundled/edited/custom states. A `customRiffs` entry with a bundled ID is a local override; reset removes it and restores the bundled chart. Active riff fallback resolves safely; takes keep their own chart ID/title snapshots |
| 2026-12-22 | Full-screen riff chart editor and single-riff JSON | Accepted | New `riff-editor` stack route edits full metadata (title, artist, source, tuning, tempo, time signature, difficulty, total bars) and notes (bar/beat, duration, string, fret, technique, slide endpoints) with bar-filtered editing, validation, unsaved-change confirmation, and bundled-override guidance. Single-riff export uses `peritia.riff` v1 with raw-chart import; ID collisions offer Replace (local override if bundled) or Import as copy |
| 2026-12-22 | Chart tuning and meter drive matching and tab math | Accepted | Added optional `RiffChart.openStringMidis` and tuning presets (Standard, Drop D, Eb Standard, D Standard, Open G, DADGAD). Follow matching, Tune mode fretboard/reference tone, MIDI derivation, and editor previews use the chart tuning; Follow summaries, restarts, and editor bar/beat helpers use the chart time signature. Legacy charts default to standard tuning and 4 beats per bar |
| 2026-12-22 | Multi-riff editor and library device-tested on a Pixel 9a | Verified | Release APK installed over existing data; verified dynamic Guitar detail card with all takes, library Edit/Export/New/Import/Record actions, bundled Drop D override with Reset restoring default, new-riff validation and save, unsaved-change guard, JSON export share sheet (`peritia-riff-test-riff.json`), file-picker import, existing-ID Replace/Import as copy prompt, active-delete fallback, and cleanup; saved takes stayed intact |
| 2026-12-26 | Follow mode records local take audio with share-sheet save | Accepted | Native `riff-audio` optionally writes the existing Follow mic PCM stream to a temp WAV under cache `riff-take-recordings/` (mono 44.1 kHz 16-bit, no second recorder); scoring/takes/XP unchanged. Results shows duration/size with Save recording (Android share sheet `audio/wav`, no in-app library) or Discard. Unsaved temp audio is deleted on discard, leaving Results/Follow, or unmount; stale files are cleaned on mount. Failure degrades to no recording without blocking the take |

---

## 14. Open decisions

These are intentionally unresolved and should be recorded here until decided.

- Exact rubric wording for every metric in every skill.
- Whether the Riff Trainer should support a free-play / no-scoring mode.
- Whether Tune mode should auto-detect the played string instead of manual string selection.
- Whether detection thresholds should have separate presets per trainer mode.
- Whether the riff recorder should preserve the exact played string/fret instead of auto-placement.
- Whether the mic recorder should capture rhythmic durations and rests instead of one note per beat.
- How strummed chords should be detected and scored (polyphonic transcription, chroma matching, or chord templates).
- Whether future charts should also support MIDI or MusicXML import beyond hand-transcription and single-riff JSON.
- Whether calibration should become an automatic loopback wizard instead of manual millisecond steps.
- Exact metric weights per skill.
- Exact attribute weights after first use.
- XP curve tuning after the first month.
- Whether a ninth “Wealth” attribute is added later.
- Domain and trademark availability for “Peritia.”
- Guided challenge assessments versus self-rating.
- Expanding curated quest content beyond the 33 launch quests.
- Whether onboarding skill selection is mandatory or skippable.
- Whether active skills are capped or all nine can be selected.
- Whether the Skill Atlas shows rank pips or full rank nodes.
- Whether Skill Atlas nodes are tappable in the first release or purely visual.
- Whether inactive skills can be re-enabled without losing history.
- Whether attributes renormalize weights across active skills or treat inactive skills as zero.
- Whether custom skills are in scope for v1.2.
- Whether map pan and zoom use `react-native-gesture-handler` and Reanimated.
- Migration policy for existing level-0 skills beyond the proposed rule.
- Full locale-aware number and date formatting beyond currency selection.
- Re-assessment reminder cadence beyond the default 90 days.
- Whether to show a separate “certified level” alongside the displayed level.
- Finance score formula tuning after real data.
- Whether to support file or image evidence instead of text receipts.
- Whether to add local push notifications for reminders.
- Automated test coverage for progression and finance logic.
- iOS build and App Store readiness.
- Play Store upload keystore and release process.
- Cloud sync and multi-device conflict handling.

---

## 15. Known issues and future releases

> Backlog captured on 2026-11-22. Items here are not implemented unless explicitly marked complete.

### Known issues

| ID | Area | Issue | Expected behavior | Priority | Status |
|---|---|---|---|---|---|
| BUG-001 | Onboarding / skills | A fresh profile is seeded with all nine skills at level 0, implying the user already has every skill before choosing any. | Fresh profiles start with zero active skills. The user selects the skills they actually want to track. | High | Open — planned for v1.1 |
| BUG-002 | Navigation / Skills tab | The Skills tab is visible even when no skills are active, producing a tab full of level-0 cards. | Hide the Skills tab while the active skill list is empty. Show it after the first skill is selected. | High | Open — planned for v1.1 |

#### BUG-001 / BUG-002 — Fresh profile skill selection

Current behavior:

- `createFreshState()` builds all nine `SkillState` entries at level 0.
- The Skills tab is always present.
- The Character dashboard has no “choose your skills” step.

Expected behavior:

1. Onboarding asks which skills the user wants to track after name and currency.
2. A fresh character can start with zero active skills if the user skips selection.
3. The Skills tab is hidden while zero skills are active.
4. Character shows an empty state with a “Choose your first skill” action.
5. Selecting a skill activates it; the Skills tab appears immediately.
6. Demo profiles keep all nine seeded skills.
7. Skills can be added later from the Skills or More area; removal and archiving remain open decisions.

Proposed implementation:

- Add `activeSkillIds: SkillId[]` to `AppState`.
- Keep all nine definitions in `skills` so metrics, rubrics, icons, and demo data remain curated; filter the UI by `activeSkillIds`.
- Derived attributes treat inactive skills as level 0.
- Character level averages active skills only; it is 0 when no skills are active.
- `skillById()` must not fall back to an unrelated skill when an ID is inactive.
- Migration: activate skills with an assessment, level above 0, or completion history; leave untouched level-0 skills inactive. A reset is acceptable while the app is pre-release.
- Hide the tab in `BottomNav` and `App.tsx` when `activeSkillIds.length === 0`.
- Add an onboarding selection step and an empty-state CTA on Character.

Acceptance criteria:

- A new profile with no selected skills shows Character, Quests, Journal, and More, with no Skills tab.
- No level-0 skill cards appear before selection.
- Selecting one skill reveals the Skills tab and its detail screen.
- The demo profile still shows all nine skills.
- Existing assessed or progressed skills survive migration.

### Future releases

| ID | Feature | Target | Status |
|---|---|---|---|
| FEAT-001 | Skill Atlas — display-only Albion-style proficiency map | v1.1 | Implemented in `src/components/SkillAtlas.tsx` |
| FEAT-002 | Skill selection and active-skill management | v1.1 | Planned with BUG-001 and BUG-002 |
| FEAT-003 | Custom skills beyond the nine curated skills | v1.2+ | Open decision |
| FEAT-004 | FitBook read-only nutrition receipts | v1.1 | FitBook SQLite query + `nutrition.daily` adapter, persisted `nutritionReceipts`, pure `mergeReceipts`, Recent Nutrition, corrections/deletions, dedupe, ordering, missing-vs-zero, tests; Vitality unchanged. Automatic FitBook import + source sync reconciliation not wired |

#### FEAT-001 — Skill Atlas (display-only proficiency map)

Goal: a pannable, zoomable map that makes the character’s breadth and rank progress feel like a world map, without changing progression rules. It is a visualization, not a new unlock tree.

Proposed layout:

- Center: character emblem, name, level, and title.
- First ring: five category hubs — Music, Creative, Knowledge, Physical, Life.
- Second ring: active skill nodes, connected to their category hub.
- Each skill node shows its icon, level, rank label, and a ring of ten rank pips (I–X), or a compact branch of rank nodes.
- Metric nodes appear in a detail sheet on tap, not as permanent leaves. This keeps the map readable at nine skills.
- An optional “Show all skills” mode reveals inactive skills as dimmed, non-interactive nodes.
- Node states: current or active (gold), rank-trial ready (teal), completed or mastered (violet or white), future (dim), inactive (faint).
- Edges: solid for the active path, dashed for future ranks, subtle glow for the current node. Edge fill can reflect XP toward the next level.
- Background: obsidian with a faint radial grid; no noisy texture.
- Search: filter by skill, category, or rank.
- Controls: pinch zoom, pan, “Center on character,” “Show all,” category filter, and a legend.
- Tap a skill node: open a bottom sheet with level, rank, next gate criteria, and a button to open the existing Skill Detail screen.
- Tap a rank pip: show that rank’s requirement. No direct editing.
- Empty state: if no active skills exist, show the same “Choose your skills” CTA as the dashboard.

Scope boundaries:

- Read-only in the first release.
- No unlocking, spending, respec, or new XP.
- No custom node editor.
- No separate persistence beyond optional map view preferences.
- No physics simulation; layout is deterministic and precomputed.

Data and performance:

- Derive from `skills`, `activeSkillIds`, `metDemoKeys`, rank gates, and XP.
- Use `react-native-svg` for edges and nodes; add gesture handling only if needed.
- Cull off-screen nodes, cap visible nodes, and test on a mid-range Android device.
- Provide a list fallback for accessibility and small screens.

Acceptance criteria:

- The map opens from Character or More.
- It shows only active skills by default; “Show all” reveals inactive skills dimmed.
- The current skill and rank are visually obvious without reading every label.
- Tapping a node opens the correct skill detail.
- Pan and zoom stay smooth with nine skills and ninety rank pips.
- No progression state can be changed from the map.

Implementation status (2026-12-05):

- Shipped in `src/components/SkillAtlas.tsx`; the Skills tab is now the atlas.
- Center character node, five category hubs, nine skill nodes, solid active paths, dashed inactive paths, progress rings, rank-trial markers, and a tap-to-inspect detail card.
- Drag to pan, 100–180% zoom controls, and a Center reset. Pinch zoom is deferred because the project does not include `react-native-gesture-handler`.
- “All 9 / In focus” scope switch plus a roster list fallback for accessibility.
- Side quests and the Quest board use the same “in focus” definition (assessed, progressed, check-in, active quest, or completion history).

### Albion Destiny Board research

Research date: 2026-11-22. Reference: the user-provided Albion Destiny Board screenshot from the same date.

Sources:

- [Albion Online Wiki — Destiny Board](https://wiki.albiononline.com/wiki/Destiny_Board)
- [Albion Online — The Destiny Board guide](https://albiononline.com/guides/article/The-Destiny-Board+96)
- [Albion Online — Follow Your Destiny (layout)](https://albiononline.com/news/followyourdestiny)
- [All Things Albion — Destiny Board](https://allthingsalbion.com/en/destiny)
- [Albion Online Wiki — Version 31.000.1](https://wiki.albiononline.com/wiki/Version_31.000.1)
- [Albion Online Forum — Destiny Board mini-map feedback](https://forum.albiononline.com/index.php/Thread/166847-Destiny-Board-Mini-map-for-easy-scrolling)

What Albion does:

- The board is circular, built around a universal center. “Novice Adventurer” sits at the center and every branch opens from it.
- Main progression branches separate early and are color-coded: Fighting orange, Crafting green, Gathering blue, Farming yellow, and Adventuring white.
- Nodes are connected by lines. Each node represents a mastery or specialization and shows progress and requirements when selected.
- The board is pannable and zoomable, with a search field for finding specific nodes.
- A side tracker shows recent progress during normal play.
- The 2026 Radiant Wilds update hides nodes that cannot yet be progressed, subdues distant areas, shows partial progress on connections to locked nodes, and groups related specializations into combined nodes.
- The current board contains hundreds of nodes (704 in the All Things Albion data). That creates a strong sense of scale, but also navigation and performance problems.

What to borrow:

- The center-and-branches spatial model.
- Category colors and clear node states.
- Search, pan and zoom, and a “show all” toggle.
- Dimming unreachable content instead of hiding it completely.
- Tapping a node for details instead of cramming text onto the map.

What not to copy:

- Hundreds of nodes and deep specialization chains.
- Unlock or respec mechanics; Peritia already has assessments and rank gates.
- Dense icon-only labels without a list fallback.
- Long scrolling distances. Peritia’s map should fit on one or two screens.

Design implication: Peritia’s map should be a compact constellation of at most nine skill branches, not a 700-node board. The visual payoff comes from the radial composition, connected paths, and clear progress states, not from scale.

### Backlog process

- New bugs go in Known issues with an ID, expected behavior, priority, and status.
- New features go in Future releases with a target release and status.
- Research notes stay with the feature they inform.
- When an item is implemented, update its status and append a Decision Log row.

---

## 16. Change protocol

When a new decision is made:

1. Append a row to the **Decision Log**.
2. Update the relevant section of this README.
3. Mark any replaced decision as **Superseded**.
4. Update the **Last updated** date.
5. Update the mockups or implementation if needed.
6. Do not silently change the product model.

This keeps the project reproducible from scratch and prevents design drift.
