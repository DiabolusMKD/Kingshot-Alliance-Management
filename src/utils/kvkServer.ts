/**
 * KvK seasons, matches and kingdom info from kingshot.net's public API
 * (https://kingshot.net/docs), kept in our database: kvk_season, kvk_match, kingdom_info.
 * The database is read first; kingshot.net is only called for what's missing or out of date.
 * Server-only (service role client): import from route handlers.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { KingdomInfo, KvkMatch, KvkSeason, getCurrentOrNextKvk, kvkEnd, kvkStart } from './kvk';

const API_URL = 'https://kingshot.net/api';
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Matches are refetched at most this often (results come in after each phase) */
const MATCHES_REFRESH_MS = 6 * HOUR_MS;
/** A season's matchup is looked for once its KvK starts within this */
const MATCHUP_LOOKAHEAD_MS = 7 * DAY_MS;
/** Kingdom info: open date never changes, languages rarely */
const INFO_REFRESH_MS = 30 * DAY_MS;
/** A kingdom kingshot.net doesn't list yet is looked up again after this */
const INFO_MISSING_RETRY_MS = DAY_MS;

export class KingshotNetError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
    this.name = 'KingshotNetError';
  }
}

async function kingshotGet<T>(path: string, query: Record<string, string | number> = {}): Promise<T> {
  const url = new URL(`${API_URL}${path}`);
  Object.entries(query).forEach(([key, value]) => url.searchParams.set(key, String(value)));
  let response: Response;
  try {
    response = await fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store' });
  } catch (error) {
    throw new KingshotNetError(
      `Couldn't load the KvK data: ${error instanceof Error ? error.message : 'network error'}`,
      503
    );
  }
  if (response.status === 429) {
    const retry = response.headers.get('Retry-After');
    throw new KingshotNetError(`Too many requests${retry ? `: try again in ${retry}s` : ''}`, 429);
  }
  const body = (await response.json().catch(() => null)) as { status?: string; error?: string } | null;
  if (!response.ok || !body || body.status === 'error') {
    throw new KingshotNetError(
      body?.error ?? `Couldn't load the KvK data (HTTP ${response.status})`,
      response.status || 502
    );
  }
  return body as T;
}

const dbError = (what: string, error: { message: string }) => {
  const missing = /kvk_season|kvk_match|kingdom_info/.test(error.message) && /exist|schema cache/i.test(error.message);
  if (missing) return new Error('The KvK tables are missing: run the KvK migration in Supabase first.');
  if (/lastKvkMatchId|nextKvkSeasonId|nextKvkMatchId/.test(error.message)) {
    return new Error(
      'kingdom_info has no last / next KvK columns yet: run in Supabase: alter table kingdom_info add column "lastKvkMatchId" bigint, add column "nextKvkSeasonId" integer, add column "nextKvkMatchId" bigint;'
    );
  }
  return new Error(`${what}: ${error.message}`);
};

// ---------------- SEASONS ----------------

interface ApiSeason {
  season_id: number;
  season_date: string;
  kvk_title: string | null;
  description: string | null;
}

/** Every season from kingshot.net saved (new ones added, changed ones updated); returns how many were new */
export async function syncSeasons(db: SupabaseClient): Promise<{ added: number; total: number }> {
  const { data } = await kingshotGet<{ data: ApiSeason[] }>('/kvk/seasons');
  const { data: saved, error: readError } = await db.from('kvk_season').select('id');
  if (readError) throw dbError('Failed to read the seasons', readError);
  const known = new Set((saved ?? []).map((s: { id: number }) => Number(s.id)));

  const rows = data.map((s) => ({
    id: s.season_id,
    seasonDate: s.season_date,
    title: s.kvk_title,
    description: s.description,
    fetchedAt: new Date().toISOString(),
  }));
  if (rows.length > 0) {
    const { error } = await db.from('kvk_season').upsert(rows, { onConflict: 'id' });
    if (error) throw dbError('Failed to save the seasons', error);
  }
  return { added: rows.filter((r) => !known.has(r.id)).length, total: rows.length };
}

/** Saved seasons, newest first; fetched from kingshot.net when there are none yet */
export async function getSeasons(db: SupabaseClient): Promise<KvkSeason[]> {
  const read = async () => {
    const { data, error } = await db
      .from('kvk_season')
      .select('id, seasonDate, title, description')
      .order('id', { ascending: false });
    if (error) throw dbError('Failed to read the seasons', error);
    return (data ?? []) as KvkSeason[];
  };
  const seasons = await read();
  if (seasons.length > 0) return seasons;
  await syncSeasons(db);
  return read();
}

// ---------------- KINGDOM INFO ----------------

interface ApiKingdomServer {
  kingdomId: number;
  openTime: string | null;
  isExclusive: boolean | null;
  languages: string | null;
  isVerified?: boolean | null;
}

interface InfoRow extends KingdomInfo {
  infoFetchedAt: string | null;
  kvkFetchedAt: string | null;
  /** The kingdom's newest match whose KvK is over (null: none yet) */
  lastKvkMatchId?: number | null;
  /** The running or upcoming season when the matches were last fetched */
  nextKvkSeasonId?: number | null;
  /** The kingdom's match in that season (null until the matchup is known) */
  nextKvkMatchId?: number | null;
}

async function readInfoRow(db: SupabaseClient, kingdomId: number): Promise<InfoRow | null> {
  const { data, error } = await db.from('kingdom_info').select('*').eq('kingdomId', kingdomId).maybeSingle();
  if (error) throw dbError('Failed to read the kingdom info', error);
  return (data as InfoRow | null) ?? null;
}

const toInfo = (row: InfoRow | null, kingdomId: number): KingdomInfo => ({
  kingdomId,
  openTime: row?.openTime ?? null,
  isExclusive: row?.isExclusive ?? null,
  languages: row?.languages ?? null,
});

/** The kingdom's open date / languages / exclusive: saved, or fetched once and saved */
export async function getKingdomInfo(db: SupabaseClient, kingdomId: number): Promise<KingdomInfo> {
  const row = await readInfoRow(db, kingdomId);
  const age = row?.infoFetchedAt ? Date.now() - new Date(row.infoFetchedAt).getTime() : Infinity;
  const isFresh = row?.openTime ? age < INFO_REFRESH_MS : age < INFO_MISSING_RETRY_MS;
  if (row && isFresh) return toInfo(row, kingdomId);

  try {
    const { data } = await kingshotGet<{ data: { servers: ApiKingdomServer[] } }>('/kingdom-tracker', { kingdomId });
    const server = data.servers.find((s) => Number(s.kingdomId) === kingdomId);
    const saved = {
      kingdomId,
      openTime: server?.openTime ?? null,
      isExclusive: server?.isExclusive ?? null,
      languages: server?.languages?.trim() || null,
      isVerified: server?.isVerified ?? null,
      infoFetchedAt: new Date().toISOString(),
    };
    const { error } = await db.from('kingdom_info').upsert(saved, { onConflict: 'kingdomId' });
    if (error) throw dbError('Failed to save the kingdom info', error);
    return toInfo({ ...saved, kvkFetchedAt: row?.kvkFetchedAt ?? null }, kingdomId);
  } catch (error) {
    // kingshot.net down / rate limited: what we have is better than nothing
    if (row && error instanceof KingshotNetError) return toInfo(row, kingdomId);
    throw error;
  }
}

// ---------------- MATCHES ----------------

interface ApiMatch {
  kvk_id: number;
  season_id: number;
  kingdom_a: number;
  kingdom_b: number;
  prep_winner: number | null;
  castle_winner: number | null;
  castle_captured: boolean | null;
  season_date: string | null;
  updated_at?: string | null;
}

const MATCH_COLUMNS = 'id, seasonId, kingdomA, kingdomB, prepWinner, castleWinner, castleCaptured, seasonDate';

async function readMatches(db: SupabaseClient, kingdomId: number): Promise<KvkMatch[]> {
  const { data, error } = await db
    .from('kvk_match')
    .select(MATCH_COLUMNS)
    .or(`kingdomA.eq.${kingdomId},kingdomB.eq.${kingdomId}`)
    .order('seasonId', { ascending: false });
  if (error) throw dbError('Failed to read the KvK matches', error);
  return (data ?? []) as KvkMatch[];
}

async function readMatchesById(db: SupabaseClient, ids: (number | null | undefined)[]): Promise<Map<number, KvkMatch>> {
  const wanted = ids.filter((id): id is number => id != null).map(Number);
  if (wanted.length === 0) return new Map();
  const { data, error } = await db.from('kvk_match').select(MATCH_COLUMNS).in('id', wanted);
  if (error) throw dbError('Failed to read the KvK matches', error);
  return new Map(((data ?? []) as KvkMatch[]).map((m) => [Number(m.id), m]));
}

/** Every match of the kingdom from kingshot.net (either side), saved */
async function syncMatches(db: SupabaseClient, kingdomId: number, seasons: KvkSeason[]): Promise<void> {
  const all: ApiMatch[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const body = await kingshotGet<{ data: ApiMatch[]; pagination?: { hasMore?: boolean } }>('/kvk/matches', {
      kingdom_a: kingdomId,
      season: 'all',
      limit: 100,
      page,
    });
    all.push(...body.data);
    if (!body.pagination?.hasMore) break;
  }

  const now = new Date().toISOString();
  const rows = all
    .filter((m) => m.kingdom_a === kingdomId || m.kingdom_b === kingdomId)
    .map((m) => ({
      id: m.kvk_id,
      seasonId: m.season_id,
      kingdomA: m.kingdom_a,
      kingdomB: m.kingdom_b,
      prepWinner: m.prep_winner,
      castleWinner: m.castle_winner,
      castleCaptured: m.castle_captured,
      seasonDate: m.season_date,
      sourceUpdatedAt: m.updated_at ?? null,
      fetchedAt: now,
    }));
  if (rows.length > 0) {
    const { error } = await db.from('kvk_match').upsert(rows, { onConflict: 'id' });
    if (error) throw dbError('Failed to save the KvK matches', error);
  }

  // The last and the running / upcoming KvK, so later visits know from the database alone
  // whether anything is due (see isDue)
  const seasonsById = new Map(seasons.map((season) => [season.id, season]));
  const endOf = (m: { seasonId: number; seasonDate: string | null }) => {
    const season = seasonsById.get(m.seasonId) ?? (m.seasonDate ? { seasonDate: m.seasonDate } : null);
    return season ? kvkEnd(season).getTime() : null;
  };
  const last = rows
    .filter((m) => {
      const end = endOf(m);
      return end !== null && end <= Date.now();
    })
    .sort((a, b) => b.seasonId - a.seasonId)[0];
  const nextSeasonId = getCurrentOrNextKvk(seasons)?.season.id ?? null;
  const next = nextSeasonId === null ? undefined : rows.find((m) => m.seasonId === nextSeasonId);

  const { error } = await db.from('kingdom_info').upsert(
    {
      kingdomId,
      kvkFetchedAt: now,
      lastKvkMatchId: last?.id ?? null,
      nextKvkSeasonId: nextSeasonId,
      nextKvkMatchId: next?.id ?? null,
    },
    { onConflict: 'kingdomId' }
  );
  if (error) throw dbError('Failed to save the kingdom info', error);
}

const hasResults = (m: KvkMatch) =>
  m.kingdomA === -1 || m.kingdomB === -1 || (m.prepWinner != null && m.castleWinner != null);

/**
 * Whether kingshot.net should be asked again, from the saved last / next KvK alone: never fetched,
 * the running / upcoming KvK changed, its matchup is due but unknown, or results are due but missing.
 * At most once per MATCHES_REFRESH_MS.
 */
async function isDue(db: SupabaseClient, row: InfoRow | null, seasons: KvkSeason[], now = Date.now()) {
  if (!row?.kvkFetchedAt) return true;
  if (now - new Date(row.kvkFetchedAt).getTime() < MATCHES_REFRESH_MS) return false;

  const current = getCurrentOrNextKvk(seasons, new Date(now))?.season ?? null;
  if ((current?.id ?? null) !== (row.nextKvkSeasonId ?? null)) return true;

  const byId = await readMatchesById(db, [row.lastKvkMatchId, row.nextKvkMatchId]);
  const next = row.nextKvkMatchId != null ? byId.get(Number(row.nextKvkMatchId)) : undefined;
  if (current) {
    const start = kvkStart(current).getTime();
    // Matchup published shortly before the KvK starts
    if (!next && start <= now + MATCHUP_LOOKAHEAD_MS) return true;
    // Results come in after each phase
    if (next && start < now && !hasResults(next)) return true;
  }

  const last = row.lastKvkMatchId != null ? byId.get(Number(row.lastKvkMatchId)) : undefined;
  if (last && !hasResults(last)) {
    const season = seasons.find((s) => s.id === last.seasonId);
    // kingshot.net may never fill in an old one: stop asking after a month
    if (season && kvkEnd(season).getTime() > now - 30 * DAY_MS) return true;
  }
  return false;
}

/** The saved info row, after refreshing the kingdom's matches from kingshot.net when due */
async function refreshMatchesIfDue(db: SupabaseClient, kingdomId: number, seasons: KvkSeason[]) {
  const row = await readInfoRow(db, kingdomId);
  if (!(await isDue(db, row, seasons))) return row;
  try {
    await syncMatches(db, kingdomId, seasons);
  } catch (error) {
    // kingshot.net down / rate limited: what we have is better than nothing
    if (row?.kvkFetchedAt && error instanceof KingshotNetError) return row;
    throw error;
  }
  return readInfoRow(db, kingdomId);
}

/** The kingdom's matches, newest first: saved, fetched when there are none or results are due */
export async function getKingdomMatches(
  db: SupabaseClient,
  kingdomId: number,
  seasons: KvkSeason[]
): Promise<KvkMatch[]> {
  await refreshMatchesIfDue(db, kingdomId, seasons);
  return readMatches(db, kingdomId);
}

/** The kingdom's last finished KvK match (null when none), from the saved last KvK */
export async function getLastKvkMatch(
  db: SupabaseClient,
  kingdomId: number,
  seasons: KvkSeason[]
): Promise<KvkMatch | null> {
  const row = await refreshMatchesIfDue(db, kingdomId, seasons);
  if (row?.lastKvkMatchId == null) return null;
  return (await readMatchesById(db, [row.lastKvkMatchId])).get(Number(row.lastKvkMatchId)) ?? null;
}
