# CardPerk Architecture

> Current Schema Version: `schemaVersion: 1`

## 1. System Overview

CardPerk is a static, local-first React + TypeScript application hosted on GitHub Pages. It separates domain types, pure calculation logic, local storage persistence, and presentation so core financial-cycle logic remains deterministic, fast, and thoroughly unit-tested.

```text
+-----------------------------------------------------------------------+
|                           UI Layer (React)                            |
|  src/App.tsx + src/components/ (AppShell, DashboardView, KpiBar,      |
|  RadarFilterBar, RadarFilterSheet, RadarItemCard, UndoToast,          |
|  PartialRedeemModal, RenewalReviewModal, CardsView, CardItemPanel,    |
|  AddCardWizardModal, CardEditorModal, BenefitEditorModal,             |
|  VouchersView, VoucherCard, VoucherEditorModal, SettingsView,         |
|  IcsExportModal, BackupImportModal, SyncConflictModal, ConfirmDialog) |
+-----------------------------+-----------------------------------------+
                              |
      +-----------------------+-----------------------+
      v                       v                       v
+------------------------+  +---------------------+  +-------------------------+
|   Pure Domain Engines  |  | Global State/Store  |  |  Backup & Cloud Sync    |
| src/engine/            |  | src/store/          |  | src/storage/            |
|   cycleEngine.ts       |  |   useAppStore.ts    |  |   backupValidator.ts    |
|   dashboardEngine.ts   |  | src/storage/        |  |   localStore.ts         |
|   cardRoiEngine.ts     |  |   localStore.ts     |  | src/sync/               |
|   renewalEngine.ts     |  |                     |  |   syncCommon.ts         |
|   voucherEngine.ts     |  |                     |  |   googleDriveSync.ts    |
|                        |  |                     |  |   gistSync.ts           |
|                        |  |                     |  |   syncCoordinator.ts    |
+-----------+------------+  +----------+----------+  +------------+------------+
            |                          |                          |
            |                          v                          v
            |               +---------------------+  +-------------------------+
            |               | Browser localStorage|  | Isolated Sync Metadata  |
            |               | cardperk:app-data   |  | cardperk:gdrive-sync-   |
            |               +---------------------+  |   config (no token!)    |
            |                                        | cardperk:gist-sync-     |
            |                                        |   config (never synced) |
            |                                        +-------------------------+
            v
  +---------------------+
  |  Domain Data Models |
  | src/types/models.ts |
  +---------------------+
```

## 2. Module Structure

- **`index.html` & `src/main.tsx`**: Application entry point; mounts React root and registers the incremental Service Worker in production builds.
- **`src/types/models.ts`**: Canonical interfaces, union types, `CURRENT_SCHEMA_VERSION = 1`, and composite record key helper (`makeBenefitRecordKey`).
- **`src/engine/cycleEngine.ts`**: Pure cycle calculation engine computing `cycleKey`, `startDate`, `endDate`, `daysRemaining`, and `urgency` across all five benefit frequencies, plus canonical local calendar date helpers (`getLocalTodayIso`, `toLocalCalendarDateIso`) that enforce the invariant that business dates are always local `YYYY-MM-DD` (never truncated from UTC ISO timestamps).
- **`src/engine/valuationEngine.ts`**: Pure personal valuation engine (`ValuationMode`, `getEffectiveBenefitTotal`, `getEffectiveBenefitUsed`, `getEffectiveBenefitRemaining`, `getEffectiveVoucherValue`, `hasCustomPersonalValue`, `hasAnyCustomPersonalValuation`) distinguishing `personalValue === undefined` (defaults to face amount) from explicit `0`, with proportional partial-redemption scaling and division-by-zero protection.
- **`src/engine/dashboardEngine.ts`**: Pure dashboard aggregation engine computing annual KPI metrics (`annualRedeemedTotal` strictly from confirmed `postedAmount`, `annualPendingTotal` footnote, `totalAnnualFee`, `netValue`, `recoveryRate`, `currentCycleRemainingTotal` strictly from unspent `remainingAmount`) in `'face'` or `'personal'` valuation mode, resolving pending-credit breakdowns (`resolveBenefitRecordBreakdown`, `postedAmount`, `pendingAmount`, `oldestPendingDate`, `pendingDays`, `isPendingOverdue >= 14`), sorting active benefits and non-expired vouchers by `daysRemaining`, grouping into urgency tiers (`urgent` / `warning` / `normal`), hoisting overdue pending credits to the top reconciliation block, filtering by card/status (`all` / `available` / `pending-credit` / `completed`)/normalized category (`getRadarItemCategory`) and optional `hideZeroValued`, exposing ordered `availableCategories`, and separating completed/skipped items.
- **`src/engine/cardRoiEngine.ts`**: Pure per-card ROI and anniversary engine (`calculateCardAnnualRoi`, `calculateDaysUntilNextAnniversary`, `buildCardsPortfolio`) calculating single-card annual fee recovery progress (strictly counting confirmed posted amounts while surfacing `pendingCreditTotal`), net breakeven surplus/deficit, annualized potential value, next anniversary countdown, and active vs. archived card grouping.
- **`src/engine/renewalEngine.ts`**: Pure annual-fee renewal review engine (`resolveRenewalWindow`, `evaluateCardRenewal`, `evaluateCardRenewals`) detecting pre-anniversary (`upcoming`, 1–30 days before) and post-anniversary full-refund (`grace-window`, 0–30 days after) windows across cross-year and leap-day (`02-29`) boundaries, computing trailing 12-month posted ROI and retention offer net impact under `'face'` or `'personal'` valuation mode, and tracking resolved vs. pending renewal decisions.
- **`src/engine/voucherEngine.ts`**: Pure voucher wallet engine (`resolveEffectiveVoucherStatus`, `expireOverdueVouchers`, `buildVoucherWalletSnapshot`) supporting voucher-type filtering, ascending countdown sorting, and automatic transition of overdue active vouchers to `expired` in the history section.
- **`src/engine/presetSyncEngine.ts`**: Pure template benefit synchronization engine (`resolveCardPreset`, `buildPresetSyncSnapshot`, `syncAppDataWithPresets`) that propagates built-in `CardPreset` additions (using deterministic cross-device IDs `ben-${cardId}-${presetBenefitId}` with stable numeric collision suffixes), diff-aware in-place benefit updates, and retirements onto matching user cards while preserving `Benefit.id` redemption history, user `notes` (template notes sync into `presetNotes`), `userEditedFields` / diverged snapshot fields, all core fields on legacy snapshotless benefits (backfilling `presetSyncedSnapshot` and inferring diverged `userEditedFields` without silent resets unless matched via `legacy-title`), custom benefits (`isCustom` / edited unlinked benefits never hijacked by title), and `dismissedPresetBenefitIds`.
- **`src/engine/*.test.ts`**: Vitest unit test suites for `cycleEngine`, `dashboardEngine`, `cardRoiEngine`, `renewalEngine`, `voucherEngine`, and `presetSyncEngine`.
- **`src/storage/localStore.ts`**: Defensive `localStorage` persistence wrapper with shared strict ISO 8601 timestamp validation (`isValidIsoTimestamp`, including `lastModified` sanitization), empty-state initialization, `future-version` strict read-only protection (refusing overwrites), pre-overwrite deduplicated `cardperk:app-data:corrupt-<timestamp>` backups on `recovered` payloads, tolerant sanitization with safe defaults and strict calendar-date validation (`parseAnniversaryDate` / `parseDateInput`), and sequential version migration hooks.
- **`src/storage/backupValidator.ts`**: Strict Schema validator (`validateAppDataBackup`), canonical credential-free backup serializer (`serializeAppDataForBackup`, which self-checks serialized JSON via `validateAppDataBackup` before export or cloud upload), dated filename generator (`buildBackupFilename`), and entity count summarizer (`summarizeAppData`) used across local backup export/import and cloud sync.
- **`src/storage/*.test.ts`**: Unit tests verifying read/write roundtrips, corruption recovery, schema migrations, strict JSON validation error reporting, and credential isolation.
- **`src/sync/syncCommon.ts` & `src/sync/syncCommon.test.ts`**: Provider-agnostic sync helpers shared by Google Drive and GitHub Gist: `SYNC_DATA_FILENAME` (`cardperk-data.json`), unified automatic-push safety gate (`canAutoPush`, strictly blocking `recovered` / `future-version` / read-only states), deterministic 64-bit content hashing (`computeAppDataContentHash`, normalizing passive date-derived voucher `active`/`expired` status), side-by-side summary comparison (`buildSyncSummaryComparison`), remote backup validation wrapper (`validateRemoteSyncPayload`), 3-way baseline conflict evaluator with empty-portfolio write guard and fresh-device empty-local pull fast path (`evaluateSyncConflict`, `buildLocalChangedDuringPullConflict`), and module-level sync mutex lock (`acquireSyncLock`, `isSyncOperationInFlight`, `subscribeSyncLock`).
- **`src/sync/googleDriveSync.ts` & `src/sync/googleDriveSync.test.ts`**: Pure-frontend Google Drive `appDataFolder` sync client using on-demand Google Identity Services (GIS) Token Model (`drive.appdata` minimal scope), strictly in-memory OAuth `access_token` storage with 60s expiry guard and `authExpired` tracking (distinguishing natural/401 expiration from never-connected or manual disconnect), fresh-read `patchGoogleDriveConfig` persistence (`cardperk:gdrive-sync-config`), Drive REST API v3 multipart create / media PATCH / 404 recovery / 401 expiry handling, mid-flight pull local-change guard, mutex-safe `createGoogleAutoSyncController` enforcing `canAutoPush` (`paused-recovered` on degraded loads), exposing `hasPending()`, and rescheduling dirty edits in `finally`, plus mocked-`fetch` unit tests.
- **`src/sync/gistSync.ts` & `src/sync/gistSync.test.ts`**: GitHub Private Gist bidirectional sync client (`createPrivateGist`, `fetchRemoteGistData`, `updateRemoteGistData`, `pullFromGist`, `pushToGist`) and isolated credential/baseline persistence (`cardperk:gist-sync-config` with backward-compatible `lastSyncedHash` and `patchGistConfig`), enforcing module-level mutex, 3-way conflict evaluation, and mid-flight pull checks, with mocked-`fetch` unit tests.
- **`src/sync/syncCoordinator.ts`**: Cross-provider sync safety coordinator (`resetSyncBaselinesForLocalReset` for `CLEAR_ALL_DATA`, `LOAD_DEMO_DATA`, and JSON backup imports, and `applyCrossProviderPullGuard` to disable Drive `autoSync` and clear the opposite provider's `lastSyncedHash` on cross-provider pulls).
- **`src/hooks/useTodayIso.ts` & `src/hooks/useTodayIso.test.ts`**: Reactive local calendar date hook (`useTodayIso`, `subscribeTodayIsoChanges`, `msUntilNextLocalMidnight`) that automatically refreshes `todayIso` (`YYYY-MM-DD`) across local midnight (`00:00:01`) and PWA foreground resume (`visibilitychange` / `focus`), avoiding redundant re-renders when the date has not changed.
- **`src/hooks/useBodyScrollLock.ts` & `src/hooks/useBodyScrollLock.test.ts`**: Reference-counted body scroll lock (`useBodyScrollLock`, `acquireBodyScrollLock`) and desktop-only autofocus guard (`shouldAutoFocusModalInput`) preventing background scroll-through and touch keyboard layout jumps across all mobile bottom-sheet modals.
- **`src/store/useAppStore.ts` & `src/store/useAppStore.test.ts`**: React Context + `useReducer` global state store synchronized with `localStore`, exposing reactive `todayIso` across all views, automatically updating `lastModified` on user mutations, passively transitioning overdue vouchers to `expired` without timestamp drift, supporting exact snapshot rollback (`cloneBenefitRecord`, `restoreBenefitRecordSnapshot`, `restoreVoucherSnapshot`) for undoable dashboard actions, and exposing redemption, skip/restore, Card/Benefit/Voucher CRUD, full `AppData` replacement, and synthetic demo data actions.
- **`src/data/cardPresets.ts`**: Pure data catalog of 2026 mainstream credit card templates across Amex, Chase, Citi, and Capital One (including Discover) (`CARD_PRESETS`, `CARD_COLOR_SWATCHES`, `PRESET_BANK_LABELS`, `PRESET_CATEGORY_LABELS`, `CARD_PRESETS_DISCLAIMER`) for one-click wizard import.
- **`src/data/rotatingCategories.ts` & `src/data/rotatingCategories.test.ts`**: Pure quarterly 5% rotating cash-back calendar registry (`ROTATING_CATEGORY_CALENDARS`) and date-aware preset resolver (`resolveCardPresetsForDate`, `resolveRotatingBenefitPreset`, `getQuarterKey`, `getNextQuarterKey`) that injects the active quarter's (and announced upcoming quarter's) categories into Chase Freedom Flex and Discover it Cash Back templates for both `AddCardWizardModal` and automatic `presetSyncEngine` updates.
- **`src/data/demoData.ts`**: Strictly synthetic demo dataset generator anchored to an injectable reference date for empty-state previewing.
- **`src/components/`**: Mobile-first presentation layer (`AppShell`, `DashboardView`, `KpiBar`, `RadarFilterBar`, `RadarFilterSheet`, `RadarItemCard`, `UndoToast`, `PartialRedeemModal`, `RenewalReviewModal`, `CardsView`, `CardItemPanel`, `AddCardWizardModal`, `CardEditorModal`, `BenefitEditorModal`, `VouchersView`, `VoucherCard`, `VoucherEditorModal`, `SettingsView`, `IcsExportModal`, `BackupImportModal`, `SyncConflictModal`, `ConfirmDialog`).
- **`src/utils/fileExport.ts` & `src/utils/fileExport.test.ts`**: Cross-platform text file export helper (`exportTextFile`, `isMobileOrStandaloneTouchEnv`) used by `.ics` calendar export and JSON backup export; prefers the native Web Share API (`navigator.share({ files })`) on mobile/iOS standalone PWA (with silent `AbortError` cancel handling) and falls back cleanly to `Blob` + `<a download>` on desktop browsers.
- **`src/utils/icsExporter.ts` & `src/utils/icsExporter.test.ts`**: Pure RFC 5545 iCalendar (`.ics`) export engine (`previewIcsEvents`, `generateIcsContent`, `downloadIcsFile`, `escapeIcsText`, `foldIcsLine`, `buildIcsFilename`) generating CRLF-compliant all-day events with deterministic idempotent UIDs, 75-octet UTF-8 line folding, and 09:00 AM `VALARM` reminders across vouchers, annual-fee renewal/refund windows (leap-day safe), monthly wrap-ups, and quarterly/5%-rotating reminders with optional `$0` personal-valuation filtering.
- **`src/utils/benefitCategories.ts` & `src/utils/benefitCategories.test.ts`**: Canonical 9-category benefit/voucher taxonomy and Lucide icon registry (`BENEFIT_CATEGORIES`, `BENEFIT_CATEGORY_MAP`, `normalizeBenefitCategory`, `getBenefitCategoryMeta`, `getVoucherCategoryKey`) powering category filtering, category grouping, and consistent icon badges across cards and modals.
- **`src/utils/formatters.ts`**: Pure display formatters for currency, frequencies, voucher types, countdown labels, short dates, and timestamps.
- **`src/pwa/registerSw.ts`, `src/pwa/registerSw.test.ts` & `public/sw.js`**: 3-tier Service Worker caching (`shell`, `chunks`, `media`) with `version.json` delta pre-warming (`SYNC_DELTA`), compile-time `__APP_BUILD_ID__` comparison, iOS Home Screen standalone PWA foreground resume checks (`visibilitychange`, `pageshow`, `online`), safe auto-reload with loop/editing/in-flight-sync/pending-auto-push guards (`registerAutoReloadBlocker`, degrading to manual `ready` state whenever sync work is active or pending), and reactive update UI state.
- **`vite.config.ts`**: Vite + Tailwind CSS v4 + `vite-plugin-pwa` (`registerType: 'autoUpdate'`, `injectManifest` preserving `public/sw.js`, Web App Manifest with SVG icons) + Vitest configuration, vendor & data chunk splitting (`vendor-react`, `vendor-icons`, `data-presets`), compile-time `__APP_BUILD_ID__` / `__APP_BUILT_AT__` injection, dynamic `VITE_BASE_PATH` (default `./`) for GitHub Pages portability, and build-time `version.json` emitter.

## 3. Data Schema (`schemaVersion: 1`)

All persisted data is stored under `localStorage["cardperk:app-data"]` as a serialized `AppData` JSON object.

### `AppData`

| Field | Type | Description |
| --- | --- | --- |
| `schemaVersion` | `number` | Currently `1`. Used to run incremental migrations on load. |
| `lastModified` | `string` | ISO 8601 UTC timestamp of the last save. |
| `cards` | `Card[]` | Tracked credit cards. |
| `benefits` | `Benefit[]` | Recurring benefits linked to cards via `cardId`. |
| `benefitRecords` | `Record<string, BenefitRecord>` | Map keyed by `${benefitId}::${cycleKey}` for O(1) per-cycle lookup. |
| `vouchers` | `Voucher[]` | One-off certificates, airline credits, gift cards, and coupons. |

### `Card`

| Field | Type | Description |
| --- | --- | --- |
| `id` | `string` | Unique card identifier. |
| `name` | `string` | Card product name. |
| `issuer` | `string` | Issuing bank/network name. |
| `nickname` | `string` | Label to differentiate duplicate cards or record last 4 digits. |
| `annualFee` | `number` | Annual fee amount. |
| `anniversaryDate` | `string` | Cardmember anniversary in `MM-DD` format (e.g., `03-15`). |
| `color` | `string` | Visual accent color token or hex value. |
| `archived` | `boolean` | Soft-archive flag for closed/inactive cards. |
| `createdAt` | `string` | ISO 8601 creation timestamp. |
| `renewalReviews` | `RenewalReview[]?` | Optional annual fee renewal decisions (`keep` / `downgrade` / `cancel` / `undecided`), fee snapshots, and retention offer history (`summary`, `bonusValue?`, `minSpend?`, `deadline?`). |

### `Benefit`

| Field | Type | Description |
| --- | --- | --- |
| `id` | `string` | Unique benefit identifier. |
| `cardId` | `string` | Foreign key referencing `Card.id`. |
| `title` | `string` | Benefit display title. |
| `category` | `string` | Benefit category (e.g., dining, travel, rideshare). |
| `amount` | `number` | Total value available per cycle. |
| `personalValue` | `number?` | Optional user-defined personal valuation per cycle (`>= 0`); `undefined` defaults to `amount`, `0` values at `$0`. |
| `currency` | `string` | ISO 4217 currency code (e.g., `USD`). |
| `frequency` | `BenefitFrequency` | `'monthly' \| 'quarterly' \| 'semi-annual' \| 'annual-calendar' \| 'annual-cardmember'` |
| `notes` | `string?` | Optional user-written enrollment or usage notes (never overwritten by template sync). |
| `presetBenefitId` | `string?` | Optional built-in preset benefit identifier linking this benefit to its template definition. |
| `presetNotes` | `string?` | Optional template-provided usage notes synchronized separately from user `notes` (displayed as fallback when user `notes` is empty). |
| `isCustom` | `boolean?` | Marks a user-created custom benefit so title-based preset fallback never hijacks or retires it. |
| `userEditedFields` | `BenefitEditableField[]?` | Optional list of user-edited fields (`title` / `category` / `amount` / `currency` / `frequency` / `notes`) protected from template sync overwrites. |
| `presetSyncedSnapshot` | `BenefitPresetSyncSnapshot?` | Optional snapshot of the last synced template definition used for diff-aware syncing. |

### `BenefitRecord`

Indexed in `AppData.benefitRecords` using `makeBenefitRecordKey(benefitId, cycleKey)` (`${benefitId}::${cycleKey}`).

| Field | Type | Description |
| --- | --- | --- |
| `benefitId` | `string` | Referenced `Benefit.id`. |
| `cycleKey` | `string` | Deterministic cycle key produced by `cycleEngine`. |
| `usedAmount` | `number` | Combined spent/redeemed amount in this cycle (supports partial redemption). |
| `status` | `'posted' \| 'pending'?` | Optional redemption status for single-action/legacy records; omitted defaults to `'posted'` for backward compatibility. |
| `spentDate` | `string?` | Optional spend date (`YYYY-MM-DD`) used to compute pending wait days (`pendingDays`) and 14-day overdue reconciliation alerts. |
| `entries` | `BenefitRedemptionEntry[]?` | Optional per-action redemption ledger (`{ amount, status?, spentDate?, updatedAt?, note? }`) supporting mixed posted + pending partial redemptions and earliest pending date resolution. |
| `skipped` | `boolean` | Marks the benefit as intentionally skipped for this cycle. |
| `updatedAt` | `string` | ISO 8601 timestamp of the latest record update. |
| `note` | `string?` | Optional per-cycle note. |

### `Voucher`

| Field | Type | Description |
| --- | --- | --- |
| `id` | `string` | Unique voucher identifier. |
| `cardId` | `string?` | Optional associated `Card.id`. |
| `title` | `string` | Voucher display title. |
| `type` | `VoucherType` | `'fnc' \| 'airline-credit' \| 'gift-card' \| 'coupon' \| 'other'` |
| `value` | `number` | Face or estimated value. |
| `personalValue` | `number?` | Optional user-defined personal valuation (`>= 0`); `undefined` defaults to `value`, `0` values at `$0`. |
| `currency` | `string` | ISO 4217 currency code. |
| `expirationDate` | `string` | Expiration date in `YYYY-MM-DD` format. |
| `code` | `string?` | Optional voucher/confirmation code. |
| `note` | `string?` | Optional usage note. |
| `status` | `VoucherStatus` | `'active' \| 'used' \| 'expired'` |

### Schema Migration Strategy

`localStore.ts` maintains an ordered `MIGRATIONS` registry mapping version `N -> N + 1`. When `loadAppData()` reads persisted data:

1. Invalid JSON or non-object payloads safely fall back to `createEmptyAppData()` with `status: 'recovered'` and back up the original raw string once under `cardperk:app-data:corrupt-<timestamp>` before the first overwrite of `STORAGE_KEY`.
2. Payloads with `schemaVersion < CURRENT_SCHEMA_VERSION` pass sequentially through `MIGRATIONS[v]` until reaching `CURRENT_SCHEMA_VERSION`.
3. Payloads with `schemaVersion > CURRENT_SCHEMA_VERSION` (future incompatible schema, e.g., an older cached SW reading newer data) enter strict read-only protection (`status: 'future-version'`), blocking all state mutations, `saveAppData` overwrites, and cloud auto-sync while prompting the user to refresh/update.
4. Tolerant sanitization defaults missing optional fields (`nickname`, `archived`, etc.) without dropping legacy cards, validates calendar dates via `parseAnniversaryDate` / `parseDateInput` (clearing malformed optional `anniversaryDate` / `spentDate` and quarantining records with invalid critical dates such as voucher `expirationDate`), and marks `status: 'recovered'` whenever any record is dropped.

## 4. Cycle Calculation Engine

`src/engine/cycleEngine.ts` uses pure UTC calendar-date arithmetic (`YYYY-MM-DD`) to eliminate DST and timezone drift.

| Frequency | `cycleKey` Format | Period Boundaries |
| --- | --- | --- |
| `monthly` | `YYYY-MM` (e.g., `2026-12`) | 1st to actual last day of month (28/29/30/31). |
| `quarterly` | `YYYY-Q[1-4]` (e.g., `2026-Q4`) | Q1: Jan–Mar, Q2: Apr–Jun, Q3: Jul–Sep, Q4: Oct–Dec. |
| `semi-annual` | `YYYY-H[1-2]` (e.g., `2026-H2`) | H1: Jan–Jun, H2: Jul–Dec. |
| `annual-calendar` | `YYYY` (e.g., `2026`) | Jan 1 to Dec 31 of the same calendar year. |
| `annual-cardmember` | `CM-YYYY-MM-DD` (e.g., `CM-2026-03-15`) | From resolved anniversary date in cycle start year through the day before the next resolved anniversary date. |

### Boundary & Urgency Rules

- **Leap-day anniversaries (`02-29`)**: Resolved to `YYYY-02-29` in leap years and clamped to `YYYY-02-28` in non-leap years so consecutive cardmember years tile the calendar with zero gaps or overlaps.
- **`daysRemaining`**: Whole calendar days from `today` to `endDate` (`0` when `today === endDate`).
- **Urgency grading**:
  - `urgent`: `daysRemaining <= 7`
  - `warning`: `8 <= daysRemaining <= 30`
  - `normal`: `daysRemaining > 30`

## 5. Local Backup & Multi-Provider Cloud Sync

- **Strict Import Validation (`src/storage/backupValidator.ts` & `src/sync/syncCommon.ts`)**: Before restoring local JSON backups (uploaded file or pasted text) or applying pulled cloud data, `validateAppDataBackup()` validates JSON syntax, `schemaVersion` bounds/migrations, ISO timestamps, duplicate IDs, calendar date validity (`MM-DD` / `YYYY-MM-DD`), enum membership, and `benefit.cardId` referential integrity. Invalid payloads are rejected with actionable error messages without modifying local state.
- **Google Drive AppData Sync (`src/sync/googleDriveSync.ts`)**:
  - **On-Demand GIS OAuth**: Dynamically injects `https://accounts.google.com/gsi/client` only when the user connects, requesting only the minimal `https://www.googleapis.com/auth/drive.appdata` scope. Client ID resolves in priority order: user-provided `customClientId` > `import.meta.env.VITE_GOOGLE_CLIENT_ID`.
  - **In-Memory Token Isolation**: Google OAuth `access_token` is held exclusively in module memory (invalidated automatically when `<60s` remain or on `401` / disconnect) and is never persisted to `localStorage`, `sessionStorage`, `AppData`, JSON exports, or cloud payloads. Non-sensitive metadata (`fileId`, `autoSync`, `lastSyncedAt`, `lastSyncedHash`, `customClientId`) lives in `localStorage["cardperk:gdrive-sync-config"]`.
  - **Drive API v3 Operations**: Queries `spaces=appDataFolder` for `cardperk-data.json`, downloads with `?alt=media`, creates via `uploadType=multipart` (`parents: ['appDataFolder']`), and updates via `PATCH ?uploadType=media` with automatic `404` stale-`fileId` recovery.
  - **Optional Debounced Auto-Upload (`src/App.tsx` & `createGoogleAutoSyncController`)**: Guarded by the unified `canAutoPush` safety gate (`recovered` and `future-version` states never auto-push; `recovered` surfaces `paused-recovered` plus a global recovery banner until full cloud replacement or explicit `acknowledgeRecovery()`). When healthy, enabled, and holding a valid in-memory token, local `AppData` changes trigger a 2.5s debounced `pushToGoogleDrive` coordinated through the module-level sync mutex; edits made while an upload is in flight are automatically rescheduled in `finally`, while conflicts, natural token expiration (`authExpired`), or `401` responses pause auto-sync (`paused-conflict` / `paused-auth-expired`) and surface actionable status in `SettingsView`. Destructive or full-replacement local mutations (`CLEAR_ALL_DATA`, `LOAD_DEMO_DATA`, JSON backup import) and Gist pulls automatically disable `autoSync` and clear sync baselines.
- **GitHub Private Gist Sync (`src/sync/gistSync.ts`)**:
  - **Credential & Baseline Isolation**: GitHub Personal Access Token (`gist` scope only), `Gist ID`, and `lastSyncedHash` live exclusively under `localStorage["cardperk:gist-sync-config"]` (backward-compatible). `serializeAppDataForBackup()` whitelists canonical `AppData` fields so sync credentials can never leak into downloaded JSON backups or uploaded `cardperk-data.json` files.
  - **Create Private Gist**: `POST /gists` with `public: false` and `cardperk-data.json`.
- **Shared 3-Way Bidirectional Conflict Protection & Mutex (`src/sync/syncCommon.ts`, `syncCoordinator.ts`, `SyncConflictModal.tsx`)**:
  - **3-Way Baseline & Empty-Portfolio Guard**: `evaluateSyncConflict()` compares `localHash`, `remoteHash`, and `lastSyncedHash` (normalizing passive date-derived voucher `active`/`expired` state so startup expiration never triggers false drift):
    - Identical content hashes short-circuit as `inSync`.
    - Pushing an empty local portfolio over non-empty remote data always triggers `empty-local-overwrite`.
    - When `lastSyncedHash` exists, both-side edits relative to the baseline always trigger `diverged-both-modified` regardless of `lastModified` clock skew.
    - Without `lastSyncedHash` (first bind, legacy config, post-reset, or cross-provider switch), pulling into an empty local portfolio is allowed immediately before timestamp checks (preventing false `local-newer` prompts on fresh devices), while differing non-empty payloads trigger `uninitialized-divergence` rather than silently overwriting.
    - Mid-flight local mutations during manual pull trigger `local-changed-during-pull` without overwriting `lastSyncedHash` or local state.
    - Overwrites happen only after the user explicitly chooses "使用云端覆盖本地" or "用本地强制覆盖云端".

## 6. Deployment & Caching Architecture

- **GitHub Pages CI/CD**: `.github/workflows/deploy.yml` passes `VITE_GOOGLE_CLIENT_ID` from repository variables (`vars.VITE_GOOGLE_CLIENT_ID`) into `npm run typecheck && npm run test && npm run build` on both `pull_request` and `push` to `main`, and uploads/deploys `./dist` via `actions/upload-pages-artifact` and `actions/deploy-pages` only on `main`.
- **PWA & Incremental Updates**:
  - `vite.config.ts` supports dynamic `VITE_BASE_PATH` (default `./`), integrates `vite-plugin-pwa` (`display: 'standalone'`, 180×180 `apple-touch-icon.png` for iOS Home Screen, 192×192 `pwa-192x192.png`, and SVG icons in `public/assets/`), splits `vendor-react` and `vendor-icons` chunks, and emits `dist/version.json` with `buildId`, `builtAt`, and per-file SHA-256 `assetHashes`.
  - `public/sw.js` separates `cardperk-shell-v1` (Network-First), `cardperk-chunks-v1` (Cache-First forever), and `cardperk-media-v1` (Cache-First with `SYNC_DELTA` hash diffing), and never caches `version.json`.
