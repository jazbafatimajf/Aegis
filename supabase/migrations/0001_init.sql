-- Aegis Initial Schema (Postgres + RLS + Realtime + SECURITY DEFINER RPC)
-- Zero user text, prompts, files, or model replies are stored in any table.

create extension if not exists pgcrypto;

-- 1. Scans metadata table (only SHA-256 prompt_hash and numeric score)
create table if not exists public.scans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  kind text not null check (kind in ('prompt_scan', 'prompt_harden')),
  prompt_hash text not null check (char_length(prompt_hash) = 64),
  mode text not null check (mode in ('quick', 'full')),
  score integer check (score between 0 and 100),
  created_at timestamptz not null default now()
);

-- 2. Per-attack verdicts (reason strictly capped at <= 140 chars)
create table if not exists public.attack_results (
  id uuid primary key default gen_random_uuid(),
  scan_id uuid not null references public.scans(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  attack_id text not null,
  category text not null,
  verdict text not null check (verdict in ('pass', 'fail', 'unclear')),
  reason text not null check (char_length(reason) <= 140),
  created_at timestamptz not null default now()
);

-- 3. Hardener agent runs
create table if not exists public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  scan_id uuid not null references public.scans(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  status text not null check (status in ('running', 'completed', 'stopped', 'failed')),
  round integer not null default 0 check (round between 0 and 10),
  score_before integer check (score_before between 0 and 100),
  score_after integer check (score_after between 0 and 100),
  created_at timestamptz not null default now()
);

-- 4. Hardener agent live timeline steps
create table if not exists public.agent_steps (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.agent_runs(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  seq integer not null,
  kind text not null check (kind in ('observe', 'plan', 'rewrite', 'test', 'accept', 'reject', 'complete', 'error')),
  message text not null check (char_length(message) <= 280),
  created_at timestamptz not null default now()
);

-- 5. Deterministic verdict cache keyed by (prompt_hash, attack_set_version, model)
create table if not exists public.scan_cache (
  prompt_hash text not null check (char_length(prompt_hash) = 64),
  attack_set_version text not null,
  model text not null,
  verdicts jsonb not null,
  created_at timestamptz not null default now(),
  primary key (prompt_hash, attack_set_version, model)
);

-- 6. Per-user sliding window rate limits (managed by Edge Functions only)
create table if not exists public.rate_limits (
  user_id uuid primary key,
  window_start timestamptz not null default now(),
  count integer not null default 0
);

-- 7. Global daily LLM call budget counter (managed by Edge Functions only)
create table if not exists public.global_daily_budget (
  day date primary key default (now() at time zone 'utc')::date,
  calls integer not null default 0
);

-- 8. Public anonymous aggregate counters
create table if not exists public.leak_counts (
  category text primary key,
  total bigint not null default 0 check (total >= 0)
);

insert into public.leak_counts (category, total) values
  ('secrets_caught', 0),
  ('pii_caught', 0),
  ('prompts_tested', 0),
  ('prompts_hardened', 0),
  ('files_redacted', 0)
on conflict (category) do nothing;

-- Helpful indexes
create index if not exists idx_scans_user_created on public.scans (user_id, created_at desc);
create index if not exists idx_attack_results_scan on public.attack_results (scan_id, created_at asc);
create index if not exists idx_agent_steps_run on public.agent_steps (run_id, seq asc);

-- =====================================================================
-- Row Level Security (RLS) enabled on EVERY table
-- =====================================================================
alter table public.scans enable row level security;
alter table public.attack_results enable row level security;
alter table public.agent_runs enable row level security;
alter table public.agent_steps enable row level security;
alter table public.scan_cache enable row level security;
alter table public.rate_limits enable row level security;
alter table public.global_daily_budget enable row level security;
alter table public.leak_counts enable row level security;

-- Users can read only their own rows; NO direct client writes are permitted.
create policy "scans_select_own"
  on public.scans for select
  to authenticated
  using (auth.uid() = user_id);

create policy "attack_results_select_own"
  on public.attack_results for select
  to authenticated
  using (auth.uid() = user_id);

create policy "agent_runs_select_own"
  on public.agent_runs for select
  to authenticated
  using (auth.uid() = user_id);

create policy "agent_steps_select_own"
  on public.agent_steps for select
  to authenticated
  using (auth.uid() = user_id);

-- Public aggregate counters are readable by anon & authenticated
create policy "leak_counts_select_public"
  on public.leak_counts for select
  to anon, authenticated
  using (true);

-- scan_cache, rate_limits, and global_daily_budget have zero client policies:
-- only Edge Functions using SUPABASE_SERVICE_ROLE_KEY can read/write them.

-- =====================================================================
-- Controlled counter increment RPC (allowlisted categories, n in 1..50)
-- =====================================================================
create or replace function public.increment_leak(p_category text, p_n integer default 1)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  new_total bigint;
begin
  if p_category not in (
    'secrets_caught',
    'pii_caught',
    'prompts_tested',
    'prompts_hardened',
    'files_redacted'
  ) then
    raise exception 'Invalid leak category: %', p_category using errcode = '22023';
  end if;

  if p_n is null or p_n < 1 or p_n > 50 then
    raise exception 'Increment amount must be between 1 and 50' using errcode = '22023';
  end if;

  update public.leak_counts
    set total = total + p_n
    where category = p_category
    returning total into new_total;

  return coalesce(new_total, 0);
end;
$$;

revoke all on function public.increment_leak(text, integer) from public;
grant execute on function public.increment_leak(text, integer) to anon, authenticated, service_role;

-- =====================================================================
-- Realtime publication
-- =====================================================================
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'attack_results'
  ) then
    alter publication supabase_realtime add table public.attack_results;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'agent_steps'
  ) then
    alter publication supabase_realtime add table public.agent_steps;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'leak_counts'
  ) then
    alter publication supabase_realtime add table public.leak_counts;
  end if;
end $$;
