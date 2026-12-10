# Architectural & Design Decisions

This document records engineering decisions made during the build of **Aegis**.

## Stage 0 — Scaffold, Contracts & Security Foundations
1. **Stack & Build**: Vite + React 19 + TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`) + Tailwind CSS v4 (`@tailwindcss/vite`). No custom backend server is used; the only backend is Supabase (Postgres, Anonymous Auth, Realtime, Edge Functions).
2. **Centralized Product Identity**: Product name, tagline, attack-set version, concurrency, zip/OCR safety limits, and hardener budgets live in `src/config.ts` so renaming or tuning requires editing one file.
3. **Shared Contracts First**: `src/engine/contracts.ts` defines every request/response interface shared across the detection engine, React UI, Chrome extension, and Supabase Edge Functions before implementing any endpoint or UI.
4. **Strict Content Security Policy**: `index.html` enforces `default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'` (required for Tesseract.js WASM without allowing JS `eval`), `worker-src 'self' blob:` (for PDF.js and Tesseract workers), `object-src 'none'`, and `base-uri 'self'`. User-supplied text is rendered strictly as React text nodes — never via `dangerouslySetInnerHTML`.
5. **Honest Security Language**: UI copy uses "found" and "reduces accidental leaks" rather than absolute claims like "safe" or "secure", and reports "could not inspect" whenever a file or archive cannot be analyzed.
6. **Deterministic Demo Mode**: When `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` are absent (or `VITE_FORCE_DEMO_MODE=true`), the app switches automatically to a clearly badged `DEMO MODE` using deterministic local simulators so evaluators can test every flow without credentials.

## Stage 1 — Local Detection Engine & Mirrored Input Guard
7. **Overlap Resolution**: Overlapping regex/checksum candidates are resolved deterministically by severity (`critical > high > medium`), then span length, then document offset, so a `db_url` or `jwt` suppresses redundant inner `email`/`ipv4` matches.
8. **Mirrored Backdrop Editor**: Rather than replacing `<textarea>` with a `contenteditable` div (which introduces paste/selection quirks), `InputGuard` overlays a transparent `<textarea>` over a synchronized backdrop div using `ResizeObserver` and scroll mirroring.

## Stage 2 — Supabase Schema, RLS & Telemetry
9. **Zero-Content Storage**: `scans` stores only `prompt_hash` (SHA-256), `attack_results` caps `reason` at `<= 140` characters, and `leak_counts` exposes only aggregate totals mutated exclusively via `increment_leak(p_category, p_n)` (`SECURITY DEFINER`, category allowlist, `1 <= p_n <= 50`).

## Stage 3 — Local File Guard
10. **Bundled PDF Worker & Canvas Re-encoding**: `pdfjs-dist` worker is loaded from the local bundle via `new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url)` for strict CSP compatibility. Images are re-encoded onto an HTML5 `<canvas>` to strip EXIF metadata and draw solid black boxes directly over Tesseract word bounding boxes matching detected findings.

## Stages 4 & 5 — Attack Scanner & Prompt Hardener Agent
11. **Self-Contained Deno `_shared` Module**: Because `supabase functions deploy` packages files within `supabase/functions/`, Deno-compatible attack definitions and Tier-1 checks are mirrored under `supabase/functions/_shared/` alongside `cors.ts` and `guards.ts`.
12. **Tier-1 First Judging & Refusal Hygiene**: Tier 1 resolves canary leaks, XSS/exfiltration output, disallowed simulated tool calls, 6-gram prompt echoes, provider disclosure, and explicit refusals deterministically before ever invoking Tier-2 LLM judging. Demo Mode refusals avoid echoing literal `<script>`/`javascript:` tokens so refusals aren't misclassified as unsafe output.
13. **Client-Driven Hardener Rounds**: `PromptHardener` drives up to 3 `harden-round` calls from the client so each Edge Function invocation completes well within serverless timeouts while enforcing a hard 60-LLM-call ceiling and zero-regression acceptance gate.

## Stage 6 — Chrome Extension (MV3)
14. **Programmatic Vite Multi-Bundle**: `scripts/build-extension.mjs` bundles `content.ts` as a self-contained IIFE (required for MV3 content scripts) alongside `background.ts`, `popup.ts`, `options.ts`, `manifest.json`, HTML pages, and generated PNG icons into `extension/dist/`. Content UI renders inside an isolated Shadow DOM using `.textContent` only.

## Stages 7 & 8 — Opt-in Checks, Repo Mode Beta & Security Tests
15. **SSRF & Size Guards on `fetch-repo`**: `fetch-repo` restricts URLs strictly to `https://github.com/{owner}/{repo}` public repositories, verifies `private !== true` via GitHub's API, caps downloads at 15 MB, and scans at most 400 text/config files transiently without storing contents.
