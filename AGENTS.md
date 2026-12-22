# AGENTS.md

Guidance for AI coding agents working in this repository. Keep changes small, verify claims against the code, and leave the working tree clean of generated artifacts.

## Clarifying questions

- **Always ask concise clarifying questions when a request is ambiguous or when multiple readings lead to materially different work.** Do not guess scope, data model, scoring, output format, or requirements.
- **Use prompt-based questions with concrete options when the `question` tool is available;** otherwise present a short numbered question list. Put a recommended first option where appropriate, and allow a custom answer.
- Ask only questions whose answers would change the work. If ambiguity is minor, state reasonable assumptions and proceed. If a reading could cause harm or a costly mistake, ask before acting.
- Carry answers and corrections forward as the newest version of the request; do not re-ask settled questions.

## Source of truth

- **`README.md` is the project source of truth** for product, design, progression, data-model, screen, build, and scope decisions.
- Read the relevant README section before changing product behavior. Peritia is a **local-first personal life-RPG**, not a cloud app, medical app, or XP-only habit tracker.
- Product, design, technical, or scope changes must update the relevant README section and **append a Decision Log** row; update **Last updated**. Mark replaced decisions **Superseded** instead of deleting history.
- Backlog items belong in **Known issues** or **Future releases** with IDs, expected behavior, acceptance criteria, and status. Backlog items are not implemented unless marked complete.
- Do not silently change the locked product model. In v1 there are **nine curated skills**, **eight derived attributes**, **0–100 levels**, **10 ranks × 10 levels**, rank gates, practice XP within rank, Finance as a continuous skill, local-only data, JSON export/import, and no cloud/social/accounts/AI features. Check current README wording before relying on this summary.
- Follow `.gitignore`. Do not commit `node_modules/`, `.expo/`, `dist/`, generated `android/`, `modules/*/android/build/`, `.gradle`, `.cxx`, local databases, backups, caches, keys, secrets, or scratch files. Put temporary work outside the repo.
- Check `git status --short` before editing. Treat unfamiliar files or changes as user work; investigate before deleting, overwriting, or reformatting them.

## Repo map

```text
index.ts                         Expo entry point
App.tsx                          Root component, tabs, custom stack routes, navigation
app.json                         Expo app configuration
src/types.ts                     Canonical domain types, including AppState
src/screens/                     Full-screen React Native screens
src/components/                  Shared UI, charts, icons, badges, brand, layout
src/components/ui.tsx            Card, Screen, TopBar, buttons, fields, pills, stats, etc.
src/logic/                       Pure progression, attributes, finance, journal, reminders, riff logic
src/logic/progression.ts         Weighted scores, XP, rank gates, rank trials, rank labels
src/logic/attributes.ts          Eight derived attributes, especially Vitality
src/logic/journal.ts             Activity aggregation and journal views
src/data/skills.ts               Nine curated skills, metrics, rubrics, weights, key metrics, demos
src/data/quests.ts               Curated quests and XP helpers
src/data/badges.ts               Badge definitions and eligibility evaluation
src/state/AppState.tsx           React Context provider, actions, validation, normalization, persistence trigger
src/state/factory.ts             Fresh/demo state, IDs, event helpers, cloning, seeded history
src/state/storage.ts             SQLite persistence
src/theme.ts                     Colors, fonts, shared visual tokens
src/utils/date.ts                Local date keys, ISO handling, date ranges, formatting
src/utils/format.ts              clamp, numeric, text, currency formatting
modules/riff-audio/              Local Expo native Android pitch/audio module (not a general health module)
docs/                            Architecture notes; README remains source of truth
mockups/                         Static design references only
android/                         Generated native project, ignored; rebuild with Expo prebuild when needed
```

## State and persistence

- All app state is one `AppState` document in `src/types.ts`, currently `version: 1`.
- Persistence is **SQLite single-document**, not normalized tables:
  - database: `peritia.db`
  - table: `app_state`
  - row id: `1`
  - `json` column contains `JSON.stringify(state)`
  - WAL journaling is enabled
  - `app_state.updated_at` is written but domain timestamps live inside the JSON document.
- `AppProvider` loads with `loadState`, normalizes with `normalizeImported`, and saves serialized state after changes; startup `isAppState` gates whether saved data can load. Save failures are surfaced as toasts; development changes must not bypass `AppProvider`.
- Schema evolution uses `version`, `normalizeImported`, `isAppState`, defaults in `createFreshState`, and backward-compatible reads. Do **not** add SQLite table migrations for ordinary feature fields.
- **When adding persisted fields**, update all relevant pieces together:
  1. `AppState` / related types in `src/types.ts`.
  2. `createFreshState` in `src/state/factory.ts`.
  3. Demo seeding in `createDemoState` / helpers when appropriate.
  4. `normalizeImported`, `isAppState`, and load/import compatibility in `src/state/AppState.tsx`.
  5. JSON export/import expectations; import replaces the entire character and currently has no partial merge.
  6. Relevant journal, badge, derivation, screen, and README data-model sections.
- Existing saved data and older JSON backups should keep working when practical. New arrays usually default to `[]`; new scalar/object fields usually merge with fresh defaults. Do not require a new `isAppState` field check unless legacy documents are handled before validation.
- Use `cloneState()` before mutating existing state; do not mutate React context state in place. Use `makeId()`, `addEvent()`, `sortEvents()`, `registerActivity` / existing action patterns where appropriate. State-changing actions generally call `finalize()`, which evaluates badges, adds badge events, sorts events, sets state, and shows a toast.
- Add new `AppContextValue` actions with implementations and include them in both `value` and `useMemo` dependency lists. Expose only actions screens need.
- Call pure logic from `src/logic`; keep scoring, recency, normalization, and selection logic testable outside React. Screens should render derived values and call actions.
- `DailyCheckin` is one check-in per local `dateKey`, stored with `id`, `date`, `createdAt`, `sleepHours`, `sleepQuality`, `nutrition`, `mood`, `energy`, optional `note`. Saving today replaces today's existing check-in rather than stacking duplicates. `saveDailyCheckin` registers activity and adds a Journal event.
- **Current Vitality sources are sleep check-in 40%, nutrition check-in 30%, Bodybuilding 20%, Martial Arts 10%.** Vitality uses recent check-ins; there are currently no blood-test, full-body-test, lab, wearable, or medical-vitals fields. Sleep and nutrition are lightweight check-ins, not full skills. There are no health-platform integrations in v1. Verify `src/logic/attributes.ts`, not just README, before changing formulas.
- Finance is separate: monthly `FinanceCheckin` records keyed by month; `saveFinanceCheckin` uses `computeFinance`, `financeLevelWithGate`, rank-gate logic, and Finance rank labels. Do not route unrelated health data through Finance.
- `RankGateCriterion` currently supports `overall`, `metric`, and `demonstration`. Skill rank gates come from `getRankGate()`, skill metric keys, key metric thresholds, generated demonstrations, `metDemoKeys`, and `resolveAssessment()`. Adding new health/rank criteria requires updating types, gate generation, resolution, UI, quests/demonstrations if needed, and README progression rules; do not fabricate a `metricKey` that does not exist on the skill.
- Skill metric scores are 0–100. `computeWeightedScore()` uses metric weights; rank targets and key-metric minimums come from `getRankGate()`. Practice XP cannot cross rank ceilings; rank advancement requires gates. Do not change weights, XP, or gate thresholds casually.

## UI conventions

- React Native + Expo, TypeScript `strict`; React 19; no router library. Navigation is custom tabs plus a `Route[]` stack in `App.tsx`.
  - Tabs: Character (label **Attributes**), Skills, Quests, Journal, More.
  - Five tabs are rendered in current `BottomNav` wiring. README **Known issues** BUG-002 proposes hiding Skills when no skills are active, but that change is not implemented.
  - Stack routes include skill, finance, assessment, daily check-in, finance check-in, add quest, quest completion, riff trainer, badges, settings.
  - Add a new screen by creating `src/screens/X.tsx`, adding a `Route` variant, rendering it in `AppShell`, adding an open handler, and linking it from an existing screen. Full-screen flows are preferred over native modals for reliability.
- Screens usually receive `onBack` / `on...` callbacks; get `state`, `ready`, `toast`, and actions from `useApp()`. Return `null` or an empty state when `state` is null.
- Use existing `StyleSheet.create` patterns, theme tokens from `src/theme.ts`, and shared components from `src/components/ui.tsx`. Keep mobile-first, dark, restrained styling; portrait Android is the primary platform. There is no NativeWind, React Hook Form, Zod, external chart library, or React Native component test framework; focused pure-logic tests use `npm test`.
- Use `AppIcon` for icons; verify icon names against `src/components/AppIcon.tsx`. Add icon mappings there only when necessary.
- Forms are controlled React Native inputs. Reuse `TextField`, `ScaleRow`-style sliders where appropriate, `ChoiceChips`, `SegmentedControl`, `GoldButton`, `OutlineButton`, and `Pill`. Validate numeric input and keep optional fields optional. Labels, hints, empty states, and error/toast copy should match existing tone.
- Use `formatDate`, `formatDateTime`, `relativeDate`, `dateKey`, `todayKey`, `addDays`, `monthKey`, and local-date helpers from `src/utils/date`. Preserve ISO timestamps internally; format only for display. Do not mix `YYYY-MM-DD` local date keys with full ISO timestamps without checking call sites.
- Keep derived character data from `deriveCharacter()`, `deriveAttributes()`, `attributeValue()`, `rankLabelForLevel()`, `rankGateSummary()`, `workingSkills()`, `workingSkillIds()`, and related helpers instead of reimplementing progression in screens.
- Curated skill content comes from `SKILLS` / `SKILL_BY_ID`; curated quests from `CURATED_QUEST_BY_ID` / `STARTER_SIDE_QUESTS`; badge definitions from `BADGES` / `BADGE_BY_ID`. Preserve existing naming, accent colors, icons, metric keys, rubric structure, and demo key conventions.
- Update `ATTRIBUTE_INFO`, `DailyCheckinScreen`, `CharacterScreen`, `MoreScreen`, `JournalScreen`, `SettingsScreen`, and badge copy only when their displayed claims change. Do not leave UI copy contradicting actual scoring.
- Accessibility: provide `accessibilityRole`, `accessibilityLabel`, readable contrast, hit slop, clear pressed states, and text labels rather than icon-only actions when practical. Respect existing `haptic()` settings.

## Implementation checklist

For a feature change, check all applicable layers:

- [ ] Confirm scope against README; record unresolved product choices in Open decisions rather than inventing locked semantics.
- [ ] Add/adjust canonical types in `src/types.ts`.
- [ ] Implement pure logic in `src/logic`; reuse `clamp`, `clampScore`, `average` patterns, date helpers, and existing scoring conventions.
- [ ] Add `AppProvider` action + persistence-safe mutation + Journal/event + badge implications + toast wording.
- [ ] Seed fresh/demo state; normalize saved and imported state; preserve old data; update export/import compatibility.
- [ ] Add or update screen + `App.tsx` route + navigation + empty/loading states.
- [ ] Update curated data (skills, quests, badges) only when the feature requires it; keep metric keys and demo keys stable.
- [ ] Update README relevant section + Data model + Screens + attribute/progression details + Decision Log + Last updated.
- [ ] Check local-first privacy implications; never log secrets or sensitive personal data; no network calls unless explicitly approved.
- [ ] Run checks below and inspect `git diff` / `git status`.

## Commands

Run from repo root.

```bash
npm install
npm run typecheck       # tsc --noEmit, strict TypeScript
npm test                # Node test runner + tsx; focused pure-logic tests
npx expo-doctor         # Expo project health check
npm start               # Expo dev server
npm run android         # native debug build + run on connected Android device
npm run ios             # iOS dev build where supported
npm run web             # Expo web; web app is out of scope for v1 product checks
```

Android release (see README for required JDK 21, Android SDK, NDK/CMake, signing, and artifact details):

```bash
npx expo prebuild --platform android --no-install
npm run android:release
```

- `npm run android:release` runs `cd android && ./gradlew assembleRelease`.
- **Focused automated tests** use Node’s test runner + `tsx`; `npm test`. No React Native component test framework is installed. `npm run typecheck` + `npx expo-doctor` remain standard checks. Do not claim tests ran without checking output. Add focused checks for pure logic when implementing risky scoring/data changes.
- `npm run typecheck` passed on the clean checkout; rerun it after edits. `npx expo-doctor`, Android builds, and on-device tests require local tooling/device; report honestly if not run.
- Android package is `com.peritia.app`; app name is **Peritia**; scheme is `peritia`.
- Do not hand-edit generated `android/` output. Android native changes, if truly required, must be reproducible through Expo config, prebuild, or a tracked local Expo module; avoid adding native dependencies unless necessary.
- Riff Trainer uses `modules/riff-audio`, Android `AudioRecord`, local YIN pitch detection, mic permission, and no cloud audio. Do not break it while changing shared state. Generated native build output is ignored. Device testing is separate from typecheck.

## Code style

- Match surrounding naming, file layout, TypeScript style, StyleSheet structure, copy tone, and component patterns.
- Keep changes minimal and scoped; do not rewrite unrelated screens, progression, README sections, generated output, or lock files.
- Prefer existing helpers over new abstractions; add shared components/logic only when reused or needed for clarity.
- Avoid `any`, unsafe casts, hidden mutation, side effects during render, and silent failure. Validate unknown persisted/imported data. Surface recoverable errors via existing toast/error patterns.
- Keep personal data local by default. Health, finance, journal, profile, riff, and backup data are sensitive; avoid verbose logging, test fixtures with real personal data, committed backups, or network transmission.
- Preserve offline/local-first behavior. Core flows must not require auth, cloud sync, external services, or AI.
- Update docs when behavior changes. Do not report “done” unless checks actually ran and results are known; list what was and wasn't verified.

## Suggested prompts for future agents

```text
Read AGENTS.md and README.md. Implement <feature>. Keep changes scoped, preserve saved-data compatibility, update relevant README sections + Decision Log, run npm run typecheck and npx expo-doctor, and report exactly what was verified.
```

```text
Before changing Vitality, health check-ins, rank gates, Finance, or AppState, inspect src/logic/attributes.ts, src/logic/progression.ts, src/state/AppState.tsx, src/state/factory.ts, src/types.ts, relevant screens, README section 6/9/10, and existing saved-data normalization. Ask for product decisions that are not locked in README.
```
