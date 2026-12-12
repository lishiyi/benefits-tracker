# AGENTS.md — CardPerk Engineering Guidelines

## 1. Project Positioning

**CardPerk** is a pure-frontend, local-first web application for tracking credit card recurring benefits and expiring vouchers/certificates, deployed as a static site on **GitHub Pages**.

- **Zero backend**: All state lives client-side in browser `localStorage` (with future JSON import/export for backup).
- **Minimal dependencies**: Built with Vite, React, TypeScript (`strict`), Tailwind CSS, `lucide-react`, and Vitest. Do not add runtime libraries unless strictly justified.
- **Deterministic domain logic**: All date/cycle math lives in pure functions with injectable reference dates so edge cases are fully unit-tested.

## 2. Directory Responsibilities

| Path | Responsibility |
| --- | --- |
| `src/types/` | Canonical TypeScript domain models (`Card`, `Benefit`, `BenefitRecord`, `Voucher`, `AppData`), composite key helpers, and `CURRENT_SCHEMA_VERSION`. |
| `src/engine/` | Pure, side-effect-free calculation engines (`cycleEngine.ts`) and their unit tests (`*.test.ts`). Must never access `window`, `localStorage`, or uninjected `new Date()` in core math. |
| `src/storage/` | Client persistence layer (`localStore.ts`): `localStorage` I/O, empty-state factory, defensive parsing (never crash/white-screen on corrupted data), and versioned schema migration pipeline. |
| `src/pwa/` | Service Worker registration and incremental delta update checker (`registerSw.ts`). |
| `src/components/` | *(Future phases)* Reusable UI components. Keep business logic in `src/engine/`, not inside JSX. |
| `public/` | Static public files, including `public/sw.js` (3-tier incremental cache). |
| `.github/workflows/` | CI/CD automation for GitHub Pages deployment. |

## 3. Privacy & Security Principles (Non-Negotiable)

1. **No hardcoded personal data**: NEVER commit real personal financial data anywhere in the repository — including source code, sample fixtures, unit tests, comments, commit messages, or documentation. Forbidden items include real card numbers or last-4 digits, real account balances/fees tied to an individual, real renewal/anniversary dates, personal voucher/gift-card codes, and personal notes.
2. **Synthetic fixtures only**: All tests, seed data, and documentation examples must use obviously fictional, generic placeholder values (e.g., `"Sample Travel Card"`, `"0000"`, `"DEMO-CODE"`).
3. **Local-only data flow**: User data must stay in the user's browser. Never introduce telemetry, analytics trackers, or unauthorized outbound network requests carrying user data.

## 4. Coding & Architecture Conventions

- **Language**: Write all code, identifiers, comments, and commit messages in English.
- **TypeScript strictness**: Keep `strict: true`, `noUnusedLocals`, `noUnusedParameters`, and `noUncheckedIndexedAccess` enabled. Avoid `any`; narrow unknown inputs explicitly.
- **Timezone safety**: Represent calendar dates as `YYYY-MM-DD` (and anniversaries as `MM-DD`) and perform day arithmetic in UTC calendar math to avoid DST and local-timezone off-by-one bugs.
- **Incremental PWA updates**: Preserve vendor code splitting in `vite.config.ts`, per-asset SHA-256 manifest generation (`dist/version.json`), and 3-tier Service Worker caching (`public/sw.js`) so updates never force full asset reloads.

## 5. Mandatory Verification, Deployment & Wrap-Up Gate

Before concluding **any** task:

1. Run the full local verification pipeline and confirm zero errors:
   ```bash
   npm run typecheck && npm run test && npm run build
   ```
2. Update [`ARCHITECTURE.md`](./ARCHITECTURE.md) whenever modules, directory boundaries, data models, `schemaVersion`, or engine semantics are added or modified.
3. **Automatically commit and push** all verified changes to GitHub (`main`) with a clear English commit message.
4. **Verify GitHub Pages deployment**:
   - Monitor the `Deploy to GitHub Pages` GitHub Actions workflow (`gh run list` / `gh run watch`) until it finishes.
   - Confirm the workflow succeeds and the published GitHub Pages site (`https://lishiyi.github.io/benefits-tracker/`) loads without errors.
   - If the build, workflow, or live Pages site has any issue, automatically inspect logs, fix the root cause, re-verify locally, push again, and re-confirm a successful deployment before finishing.
