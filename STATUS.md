# Project Status (`STATUS.md`)

Generated at completion of Stage 8. All claims below reflect only what was implemented and directly verified in this workspace.

## What Works & Was Verified Locally
- **Pure Detection Engine (`src/engine/`)**: All 13 detector categories (email, international + Pakistani phones, Luhn credit cards, mod-97 IBAN, Pakistan CNIC, US SSN, IPv4, API keys, JWTs with `service_role` escalation, PEM keys, DB URIs, password phrases, high-entropy secrets), reversible masking/restore, scoring rubric, and 24-attack library (Quick 10 + Full 24).
- **Input Guard & Practice Chat (`src/app/components/InputGuard.tsx`, `PracticeChat.tsx`)**: Mirrored underline editor, Mask/Ignore/Ignore-type actions, Mask all, Copy safe version, in-memory Restore panel, one-tap fake samples, and deterministic Practice Chat.
- **File Guard (`src/app/components/FileGuard.tsx`, `zipInspector.ts`, `fileInspector.ts`)**: Text/`.env` masking download, Zip inspection with 50 MB / 500 files / compression-ratio checks & risky filename flags, EXIF GPS/device/timestamp warning + canvas metadata strip, Tesseract OCR word-bounding-box blackouts + PNG download, PDF/DOCX text-report-only scanning, and `"could not inspect"` error handling.
- **Prompt Scanner & Hardener (`PromptScanner.tsx`, `PromptHardener.tsx`)**: Quick (10) default & Full (24) modes, concurrency-5 execution queue with cancellation, Tier-1 deterministic judge, multi-round Hardener loop (max 3 rounds, target ≥ 85, zero regressions), and line-by-line diff. Verified in **Demo Mode**.
- **Chrome MV3 Extension (`extension/dist/`)**: Built cleanly via `npm run build:extension` (`content.js`, `background.js`, `popup.js`, `options.js`, `manifest.json`, HTML pages, PNG icons) bundling `src/engine` directly.
- **Builds, Lint & Tests Verified After Final Edits**:
  - `npm run build` (`tsc -b && vite build`) — passes.
  - `npm run build:extension` (`tsc -b && node scripts/build-extension.mjs`) — passes.
  - `npm run lint` (`eslint .`) — passes.
  - `npm test` (`vitest run`) — 9 test files, 35 tests pass (including RLS migration checks, zip limits, detectors, masking, attacks, hardener Demo Mode loop, opt-in Demo fallbacks, and CSP/XSS checks).

## What Runs in Deterministic Demo Mode Without Credentials
- When `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` are absent, the UI displays a persistent **DEMO MODE** banner and runs local deterministic simulators for:
  - `run-attack` & Realtime stream
  - `harden-round` & `agent_steps` timeline
  - `deep-check`, `vision-check`, and `fetch-repo` (Beta)
  - `leak_counts` stats strip counters (in-memory)

## What Was NOT Verified Against a Live Cloud Instance
- Live Supabase project deployment (`supabase db push` / executing `0001_init.sql` against hosted Postgres, live Anonymous Auth JWT issuance, live `increment_leak` RPC calls, and live Realtime WebSocket `postgres_changes` / `Broadcast` delivery).
- Live execution of the 5 Deno Edge Functions (`run-attack`, `harden-round`, `deep-check`, `vision-check`, `fetch-repo`) against a real `LLM_BASE_URL` / `LLM_API_KEY` or GitHub API.
- Manual installation and interactive testing of `extension/dist/` inside a live Chrome browser session on third-party AI chat websites.
