# Setup & Deployment Guide

Everything works immediately in **Demo Mode** with zero configuration (`npm install && npm run dev`). Follow the manual steps below only when wiring a live Supabase project, LLM provider, static host, and Chrome extension.

## 1. Create a Supabase Project & Run Migration
1. Create a new project in the [Supabase Dashboard](https://supabase.com/dashboard).
2. Open **SQL Editor** and run the full contents of [`supabase/migrations/0001_init.sql`](./supabase/migrations/0001_init.sql) (or run `supabase db push` via the Supabase CLI).
3. Verify under **Database → Publications** that `supabase_realtime` includes `attack_results`, `agent_steps`, and `leak_counts`.

## 2. Enable Anonymous Sign-ins
1. In the Supabase Dashboard, go to **Authentication → Providers → Anonymous Sign-Ins**.
2. Enable **Allow anonymous sign-ins** and save.

## 3. Configure Edge Function Secrets
Set your provider-agnostic OpenAI-compatible endpoint secrets via the Supabase CLI (never commit these keys to `.env` or client code):

```bash
supabase secrets set \
  LLM_BASE_URL="https://api.openai.com/v1" \
  LLM_API_KEY="sk-your-real-key" \
  LLM_MODEL="gpt-4o-mini" \
  LLM_VISION_MODEL="gpt-4o-mini" \
  GLOBAL_DAILY_LLM_BUDGET="1500"
```

Optional for `fetch-repo` (Beta) higher GitHub API rate limits:
```bash
supabase secrets set GITHUB_TOKEN="ghp_optional_public_read_token"
```

## 4. Deploy Edge Functions
```bash
supabase functions deploy run-attack
supabase functions deploy harden-round
supabase functions deploy deep-check
supabase functions deploy vision-check
supabase functions deploy fetch-repo
```
(`supabase/config.toml` sets `verify_jwt = true` on all five functions.)

## 5. Configure Client `.env` & Deploy Static Site
1. Copy `.env.example` to `.env`:
   ```env
   VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
   VITE_FORCE_DEMO_MODE=false
   ```
2. Build and deploy `dist/` to any static host (Vercel, Netlify, Cloudflare Pages):
   ```bash
   npm run build
   ```
   (`public/_headers` provides strict security headers for Netlify/Cloudflare Pages; `index.html` also enforces CSP via `<meta>`.)

## 6. Load the Chrome Extension (Unpacked)
1. Build the self-contained MV3 bundle:
   ```bash
   npm run build:extension
   ```
2. Open Chrome and navigate to `chrome://extensions`.
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select the `extension/dist` folder inside this repository.
5. Open the extension popup or **Options** page to edit protected hostnames, per-site selector overrides, or opt-in anonymous telemetry.
