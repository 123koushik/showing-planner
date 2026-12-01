-- Showing Day Planner schema. Run in the Supabase SQL editor, or `supabase db push`.

create extension if not exists pgcrypto;

-- One row per city: the last Open-Meteo response we fetched. The app reads this
-- instead of calling Open-Meteo on every page load (see README: caching).
create table public.weather_cache (
  city        text primary key
              check (city in ('brampton','mississauga','toronto','vaughan','oakville','milton')),
  fetched_at  timestamptz not null default now(),
  payload     jsonb not null
);

create table public.showings (
  id                uuid primary key default gen_random_uuid(),
  city              text not null
                    check (city in ('brampton','mississauga','toronto','vaughan','oakville','milton')),
  address           text not null check (char_length(address) between 5 and 200),
  agent_name        text not null check (char_length(agent_name) between 2 and 80),
  showing_date      date not null,                 -- calendar date in Toronto
  slot_start        smallint not null check (slot_start in (10, 12, 14, 16)),  -- 24h hour, Toronto time; slot is 2h long
  -- What the forecast looked like when it was booked, so we can flag it if it gets worse.
  score_at_booking  smallint check (score_at_booking between 0 and 100),
  rating_at_booking text check (rating_at_booking in ('great','good','fair','poor')),
  created_at        timestamptz not null default now()
);

-- The same property cannot be booked twice for the same slot (guards double taps and two agents).
create unique index showings_unique_slot_idx
  on public.showings (lower(address), showing_date, slot_start);

-- The list screen reads upcoming showings in date order.
create index showings_upcoming_idx on public.showings (showing_date, slot_start);

-- Security. There is no login in this task, so the browser never talks to
-- Supabase at all: every read/write goes through our Next.js API routes, which use
-- the service-role key on the server. RLS is enabled with NO policies, so the
-- public anon key (which is designed to be visible) can read and write nothing.
alter table public.weather_cache enable row level security;
alter table public.showings      enable row level security;
revoke all on public.weather_cache, public.showings from anon, authenticated;
