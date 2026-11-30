/**
 * KvK seasons, matches and kingdom info from kingshot.net's public API
 * (https://kingshot.net/docs), kept in our database: kvk_season, kvk_match, kingdom_info.
 * The database is read first; kingshot.net is only called for what's missing or out of date.
 * Server-only (service role client): import from route handlers.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { KingdomInfo, KvkMatch, KvkSeason, kvkStart } from './kvk';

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
    readonly status: number,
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
      `Couldn't reach kingshot.net: ${error instanceof Error ? error.message : 'network error'}`,
      503,
    );
  }
  if (response.status === 429) {
    const retry = response.headers.get('Retry-After');
    throw new KingshotNetError(`kingshot.net is rate limiting us${retry ? `: try again in ${retry}s` : ''}`, 429);
  }
  const body = (await response.json().catch(() => null)) as { status?: string; error?: string } | null;
  if (!response.ok || !body || body.status === 'error') {
    throw new KingshotNetError(`kingshot.net: ${body?.error ?? `HTTP ${response.status}`}`, response.status || 502);
  }
  return body as T;
}

const dbError = (what: string, error: { message: string }) => {
  const missing = /kvk_season|kvk_match|kingdom_info/.test(error.message) && /exist|schema cache/i.test(error.message);
  return new Error(missing ? 'The KvK tables are missing: run the KvK migration in Supabase first.' : `${what}: ${error.message}`);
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

async function readMatches(db: SupabaseClient, kingdomId: number): Promise<KvkMatch[]> {
  const { data, error } = await db
    .from('kvk_match')
    .select('id, seasonId, kingdomA, kingdomB, prepWinner, castleWinner, castleCaptured, seasonDate')
    .or(`kingdomA.eq.${kingdomId},kingdomB.eq.${kingdomId}`)
    .order('seasonId', { ascending: false });
  if (error) throw dbError('Failed to read the KvK matches', error);
  return (data ?? []) as KvkMatch[];
}

/** Every match of the kingdom from kingshot.net (either side), saved */
async function syncMatches(db: SupabaseClient, kingdomId: number): Promise<void> {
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
  const { error } = await db
    .from('kingdom_info')
    .upsert({ kingdomId, kvkFetchedAt: now }, { onConflict: 'kingdomId' });
  if (error) throw dbError('Failed to save the kingdom info', error);
}

/** Matches worth asking kingshot.net about again: a started KvK without its matchup or results */
function needsRefresh(matches: KvkMatch[], seasons: KvkSeason[], now = Date.now()): boolean {
  const bySeason = new Map(matches.map((m) => [m.seasonId, m]));
  return seasons.some((season) => {
    const start = kvkStart(season).getTime();
    if (start > now + MATCHUP_LOOKAHEAD_MS) return false;
    const match = bySeason.get(season.id);
    // A kingdom that didn't exist yet has no match: only recent seasons are looked for
    if (!match) return start > now - 30 * DAY_MS;
    if (match.kingdomB === -1 || match.kingdomA === -1) return false;
    // Preparation results after the preparation phase, the castle after the battle day
    return start < now && (match.prepWinner == null || match.castleWinner == null);
  });
}

/** The kingdom's matches, newest first: saved, fetched when there are none or results are due */
export async function getKingdomMatches(
  db: SupabaseClient,
  kingdomId: number,
  seasons: KvkSeason[],
): Promise<KvkMatch[]> {
  const matches = await readMatches(db, kingdomId);
  const row = await readInfoRow(db, kingdomId);
  const fetchedAt = row?.kvkFetchedAt ? new Date(row.kvkFetchedAt).getTime() : null;
  const due =
    fetchedAt === null || (Date.now() - fetchedAt > MATCHES_REFRESH_MS && needsRefresh(matches, seasons));
  if (!due) return matches;

  try {
    await syncMatches(db, kingdomId);
  } catch (error) {
    if (matches.length > 0 && error instanceof KingshotNetError) return matches;
    throw error;
  }
  return readMatches(db, kingdomId);
}
