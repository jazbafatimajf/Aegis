# VIGIL

> **Protect your AI from both sides: what you send in, and what your AI can be tricked into saying.**

VIGIL is a privacy-first AI security toolkit combining:
1. **Input Guard (100% local in browser):** Grammarly-style mirrored underline editor catching emails, international/Pakistani phones, Luhn-validated cards, mod-97 IBANs, Pakistan CNICs, US SSNs, IPv4s, API keys (OpenAI, AWS, GitHub, Google, Stripe, Slack, Bearer), JWTs (with `service_role` escalation), PEM private keys, database URIs, password phrases, and high-entropy secrets—plus reversible in-memory masking/restore and a built-in local **Practice Chat**.
2. **File & Screenshot Guard (100% local in browser):** Inspects text/code/`.env`/JSON/CSV/logs, Zip archives (50 MB / 500 files / compression-ratio bomb protection / encrypted warning), images (EXIF GPS/device/timestamp warning, canvas metadata strip, Tesseract OCR word-bounding-box blackouts), and PDF/DOCX text extraction reports.
3. **Prompt Attack Scanner ("Test my AI"):** Original 24-attack OWASP LLM-aligned evaluation suite with a brisk **Quick mode (10 attacks, default)** and **Full mode (24 attacks)**. Uses a two-tier judge (deterministic Tier 1 first; Tier 2 LLM JSON judge only on `unclear`) and streams verdicts and ephemeral replies via Supabase Realtime.
4. **Prompt Hardener Agent:** Multi-round Observe → Plan → Rewrite → Rescan + Regression Check agent loop targeting score ≥ 85 with zero regressions, streamed live via Realtime `agent_steps` with a before/after diff view.
5. **Chrome Extension (MV3):** Bundles `src/engine` into `extension/dist/` with generic prompt-box detection, floating count badge, side drawer, capture-phase warn-on-send, reply restore, and opt-in-only telemetry.
6. **Opt-in Checks & Repo Mode (Beta):** Explicit consent-gated `deep-check`, `vision-check`, and public GitHub `fetch-repo` Edge Functions.

---

## Architecture & Supabase Usage

Aegis has **no custom backend server**. Static assets run in the browser while Supabase powers Anonymous Auth, Postgres with Row-Level Security, Realtime streams, and Deno Edge Functions:

```mermaid
flowchart LR
  subgraph Browser["Browser (React + Pure TS Engine)"]
    IG["Input Guard & Practice Chat (Local)"]
    FG["File Guard: Zip, EXIF, OCR, PDF/DOCX (Local)"]
    PS["Prompt Scanner & Hardener UI"]
    EXT["Chrome MV3 Extension (extension/dist)"]
  end

  subgraph Supa["Supabase Backend"]
    AUTH["Anonymous Auth (auth.uid)"]
    RPC["RPC: increment_leak(category, n)"]
    EF_ATK["Edge Function: run-attack"]
    EF_HRD["Edge Function: harden-round"]
    EF_OPT["Edge Functions: deep-check, vision-check, fetch-repo"]
    DB["Postgres + RLS: scans, attack_results, agent_runs, agent_steps, scan_cache, rate_limits, leak_counts"]
    RT["Supabase Realtime: postgres_changes + Broadcast"]
  end

  LLM["Provider-Agnostic OpenAI-Compatible LLM Endpoint"]

  IG -->|"Anonymous counts only"| RPC
  FG -->|"Opt-in consent only"| EF_OPT
  EXT -->|"Opt-in telemetry only"| RPC
  PS -->|"Sign in anonymously"| AUTH
  PS -->|"Concurrency 5 + round calls"| EF_ATK
  PS --> EF_HRD
  EF_ATK -->|"Test harness + Tier-2 judge"| LLM
  EF_HRD -->|"Rewrite + retest + regression"| LLM
  EF_OPT -->|"Opt-in LLM/Vision"| LLM
  EF_ATK -->|"Verdict + <=140c reason + cache"| DB
  EF_ATK -->|"Ephemeral reply (never stored)"| RT
  EF_HRD -->|"agent_runs + agent_steps"| DB
  DB -->|"Live rows & leak_counts"| RT
  RT -->|"Live UI updates"| PS
```

### Privacy & Data Guarantees
- **Never stored in Postgres:** user input text, uploaded files, tested system prompts (only SHA-256 hash stored), or model replies (streamed ephemerally via Realtime Broadcast).
- **RLS everywhere:** every table in `supabase/migrations/0001_init.sql` enables Row-Level Security with no direct client inserts/updates/deletes.
- **Deterministic Demo Mode:** when Supabase env vars are unset (or `VITE_FORCE_DEMO_MODE=true`), the app shows a persistent **DEMO MODE** banner and runs local simulators without presenting demo output as live LLM verification.

---

## Honest Limitations
- Aegis **reduces accidental leaks** and catches common prompt vulnerabilities; it never claims absolute safety or security.
- Files or archives that are encrypted, malformed, or exceed safety caps report **"could not inspect"** rather than an all-clear.
- PDF and DOCX inspection reports text findings only and **does not claim redaction** of PDFs or DOCX documents.
- Image OCR blackout relies on Tesseract word bounding boxes; always visually verify the downloaded PNG before sharing.

---

## Quick Start (Local Development)

```bash
npm install
npm run dev          # Starts Vite app (automatically runs in Demo Mode without .env)
npm run build        # Type-checks and builds dist/
npm run build:extension  # Bundles Chrome MV3 extension to extension/dist/
npm run lint         # Runs ESLint
npm test             # Runs Vitest suite
```

See [SETUP.md](./SETUP.md) for the exact steps to connect your own live Supabase project and LLM endpoint, and how to load `extension/dist/` unpacked in Chrome.

---

## Credits & License
- Built with React, TypeScript, Tailwind CSS, Vite, Supabase, JSZip, exifr, Tesseract.js, pdfjs-dist, and mammoth.
- AI coding tools assisted in authoring implementation, tests, and documentation.
- Licensed under the [MIT License](./LICENSE).
