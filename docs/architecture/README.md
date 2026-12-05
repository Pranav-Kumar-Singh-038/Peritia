# Splitting the Guitar Feature from Peritia

> **Status:** Proposal — not implemented. This document captures the architecture
> discussion about separating the Riff Trainer so the main app can focus on quests,
> level-ups, and stats while feature apps contribute tracked activity.

## Summary

Split the code first, split the APK second. The guitar feature's problem isn't that
it lives in the same APK — it's that `RiffTrainerScreen.tsx` (4,495 lines) writes
directly into the single `AppState` JSON blob, including every note result and every
custom chart. Fixing that seam inside one app makes a separate APK an optional
packaging choice rather than a rewrite.

## What's coupled today

- `src/state/AppState.tsx:841` — `saveRiffTake()` computes XP, mutates `skills`,
  appends a journal event, and stores `RiffTake` (with `noteResults`) plus
  `customRiffs` in the same `app_state` row.
- `src/state/storage.ts` — the entire app is one JSON document rewritten on every
  change. Guitar takes are already a meaningful share of that document.
- `src/screens/SkillDetailScreen.tsx:47` — the guitar card reads `state.riffTakes`
  directly.
- `modules/riff-audio` — the native Kotlin/mic code is already cleanly isolated;
  that part is fine.

The actual dependency is small: **guitar needs "award practice XP to guitar and
record that it happened," and the main app needs "a summary of guitar activity."**
Everything else (charts, takes, note results, tuner, calibration, recordings) is
guitar-owned.

## Target architecture

```text
Peritia/
  apps/
    peritia/            # main APK: quests, stats, levels, journal, finance
    guitar/             # optional separate APK: trainer, tuner, library, recorder
  packages/
    core/               # types, XP/progression rules, attributes, storage schema, backup
    contracts/          # ActivityReceipt, versioning, validation, deep-link routes
    ui/                 # theme, Card, ProgressRing, Toast, etc.
  features/
    guitar/             # RiffTrainerScreen, logic/riff.ts, data/riffCharts.ts
  modules/
    riff-audio/         # native module, used only by features/guitar
```

`features/guitar` may import `packages/core` and `packages/contracts`, but **never**
`AppState`, `storage`, or the main app's screens. The main app imports only
`contracts` plus a small `GuitarSummary` type.

## The seam: activity receipts, not shared state

The feature app should emit a receipt; the core decides what it's worth.

```ts
// packages/contracts/activity.ts
export interface ActivityReceipt {
  v: 1;
  id: string;                 // idempotency key
  source: 'riff-trainer';
  skillId: 'guitar';
  occurredAt: string;         // ISO
  durationMs: number;
  summary: {
    chartId: string;
    chartTitle: string;
    mode: 'learn' | 'perform';
    score: number;
    pitchAccuracy: number;
    timingAccuracy: number;
    notesHit: number;
    notesTotal: number;
  };
  /** Optional: only when the user explicitly exports/imports a chart. */
  chart?: RiffChart;
}
```

Rules that matter:

1. **Core owns XP.** The receipt says what happened, not how much XP it's worth.
   `applyPracticeXp` and the daily claim cap stay in `packages/core`, so a second
   app can't bypass them.
2. **Idempotency.** Import by `receipt.id`; replaying the same handoff must not
   double-award.
3. **Recompute on import.** If receipts arrive late or out of order, derive the
   daily claim from the ledger rather than trusting the sender.
4. **Aggregates only in the main app.** Store
   `{chartId, bestScore, takeCount, lastPlayedAt}`; keep the 90-note `noteResults`
   in the guitar app's own database.

That last point directly answers "too detailed": the main app's state stops growing
with every take.

## How the two APKs connect

Android gives each package its own sandbox, so there is no shared SQLite file.
Options, best to worst for a local-first app:

| Mechanism | Verdict |
|---|---|
| **Deep-link + receipt file** (recommended) | Main app opens `peritia-guitar://train?...&return=peritia://import`; guitar app writes receipt JSON to its cache and launches `peritia://import?uri=...` via a `FileProvider` content URI. Works offline, explicit, versionable, no backend. |
| **Share sheet export/import** | Guitar app "Export session" → share JSON → user picks Peritia. Zero integration, but manual. Good v1 fallback and a safety net if the handoff breaks. |
| **ContentProvider** exposed by one app | Technically possible but requires custom native code, brittle across Android versions, and `sharedUserId` is deprecated. Not worth it. |
| **Shared external storage folder** | Scoped storage and permission prompts make this worse than deep links. |
| **Cloud sync (Supabase/Firebase)** | Only if you later want multiple devices. Adds a backend to a deliberately local-first app. |

For Android 11+ package visibility, add `<queries>` entries for the companion
package, and use `Linking.canOpenURL()` to decide whether to show "Open Trainer" or
"Get the Guitar app."

Suggested schemes:

- Main: `peritia://`
- Guitar: `peritia-guitar://`

Deep-link handoff flow:

```text
Main → "Open Riff Trainer" → peritia-guitar://train?return=peritia%3A%2F%2Fimport
Guitar → user finishes take → writes receipt.json
       → Linking.openURL('peritia://import?uri=content://.../receipt.json&id=<receiptId>')
Main → validates, dedupes, applies XP, shows "+10 XP · Riff Trainer"
```

If the main app isn't installed, the guitar app shows a share-sheet fallback.

## Data ownership

| Data | Owner |
|---|---|
| Skills, XP ledger, levels, quests, journal, attributes, badges, finance | Main app (`packages/core`) |
| Charts, takes, note results, recordings, tuner/calibration settings | Guitar app |
| Guitar summary (best score, take count, last played) | Main app, derived from receipts |
| Full backup | Main app exports core + receipts; guitar app exports its library; a combined `.peritia` bundle can come later |

This also means the guitar app can iterate on its schema without touching
`isAppState()` or the backup format.

## Migration path

### Phase 1 — decouple inside the current app (highest value, low risk)

1. Create `packages/contracts` with `ActivityReceipt`, `GuitarSummary`, validators.
2. Move `RiffTrainerScreen.tsx`, `logic/riff.ts`, `data/riffCharts.ts`, and
   `modules/riff-audio` into `features/guitar`.
3. Replace direct `saveRiffTake` / `saveRiffChart` / `deleteRiffChart` calls with a
   `useActivityAward()` port that emits a receipt.
4. Move `RiffTake.noteResults` and `customRiffs` out of `AppState` into a guitar
   store (its own SQLite table or DB).
5. Keep the single APK and the current UX. Add tests for daily claim + idempotent
   import.

### Phase 2 — monorepo

- npm workspaces, `apps/peritia`, shared `packages/ui` + `packages/core`, Metro
  `watchFolders` config.
- No behavior change; this is just so `apps/guitar` can exist later.

### Phase 3 — standalone guitar APK

- `apps/guitar` with `com.peritia.guitar`, its own `app.json`, icon, and version.
- Implement receipt export + deep-link return; add an import screen to the main app.
- Main app's guitar card: if the companion is installed, deep-link to it; otherwise
  show the current in-app trainer (or an install hint).

### Phase 4 — optional

- Cloud sync or a combined backup bundle, only if you actually need multi-device.

## Tradeoffs

Two APKs buy you: faster main-app builds (no native mic module, no 4.5k-line
screen), independent release cadence, and a smaller main app.

They cost you: two installs, two updates, version skew, import/dedupe bugs, two
backup paths, and a worse first-run experience. Play Store-wise it also means two
listings and two review cycles.

Given the stated goal — "main app focuses on quests and stats, tracks come from
feature apps" — a **modular monorepo with receipts is the right shape**, but the
second APK may not be needed yet. Most of the benefit comes from extracting
`features/guitar` and moving its detailed data out of `AppState`; the separate APK
is then a packaging decision that can be deferred.

## Open question

Is the main driver **build/release isolation** (ship guitar updates without
rebuilding the core) or **keeping the main app conceptually simple** (no trainer UI
in the core app at all)?

- If build/release isolation: split the APK.
- If conceptual simplicity: the module + receipt refactor alone is probably enough,
  and one install can remain.
