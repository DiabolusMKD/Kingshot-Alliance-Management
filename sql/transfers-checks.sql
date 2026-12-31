-- Transfers: passes needed and the Yes / No checks. Run once in Supabase (SQL editor), after
-- transfers.sql. Null = not filled in yet.
alter table transfer_candidate
  add column if not exists "passesNeeded" integer,      -- Transfer Passes the player needs
  add column if not exists "hasEnoughPasses" boolean,   -- has enough Transfer Passes
  add column if not exists "playerConfirmed" boolean,   -- the player confirmed the transfer
  add column if not exists "writtenInvite" boolean;     -- a written invite was sent

notify pgrst, 'reload schema';
