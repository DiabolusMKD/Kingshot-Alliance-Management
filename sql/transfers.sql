-- Transfers + Mystic Trial score. Run once in Supabase (SQL editor).
-- The transfer tables have row level security on and no policies: only the server (service role,
-- after checking the Leader / King key) reads and writes them.

-- Mystic Trial score on players (typed in; null = unknown)
alter table player add column if not exists "mysticTrialScore" integer;

-- Players of other kingdoms an alliance wants to bring in
create table if not exists transfer_candidate (
  id bigint generated always as identity primary key,
  "allianceId" bigint not null references alliance (id) on delete cascade,
  "kingdomId" integer not null,                 -- the alliance's kingdom (destination)
  "playerId" text not null,                     -- in-game player id
  name text not null default 'Unknown',
  "profilePhoto" text,
  "levelImage" text,
  level integer,
  power bigint,                                 -- from the game: compared with the Transfer Cap
  "mysticTrialScore" integer,
  "currentKingdomId" integer,
  "currentAllianceTag" text,
  "currentAllianceName" text,
  "passType" text not null default 'ordinary' check ("passType" in ('ordinary', 'special')),
  selected boolean not null default false,      -- "Add to transfer", for the next submit
  status text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'rejected')),
  "transferNumber" integer,                     -- kingshot.net's transfer number it was submitted for
  "submittedAt" timestamptz,
  "decidedAt" timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique ("allianceId", "playerId")
);
create index if not exists transfer_candidate_kingdom on transfer_candidate ("kingdomId", status, "transferNumber");
alter table transfer_candidate enable row level security;

-- The Transfer Manager's (King's) cap for the kingdom
create table if not exists kingdom_transfer_settings (
  "kingdomId" integer primary key,
  "transferCap" bigint,
  updated_at timestamptz not null default now()
);
alter table kingdom_transfer_settings enable row level security;

-- Leadership's own cap for its alliance (colours on its list only)
create table if not exists alliance_transfer_settings (
  "allianceId" bigint primary key references alliance (id) on delete cascade,
  "internalCap" bigint,
  updated_at timestamptz not null default now()
);
alter table alliance_transfer_settings enable row level security;

-- PostgREST picks up the new tables / columns
notify pgrst, 'reload schema';
