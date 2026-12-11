import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin } from '@/utils/supabaseAdmin';
import { getAccess, hashKingKey, newKingKey } from '@/utils/accessServer';
import { getLastKvkMatch, getSeasons } from '@/utils/kvkServer';
import { RulerRule, getRulerRule, kingTermEnd, seasonTitle } from '@/utils/kvk';

/**
 * The kingdom's ruler: either a King (a player of the kingdom) or a High King, never both.
 * Each rules for two weeks (kingdom."rulerUntil").
 *
 * Who can be picked follows the latest KvK (utils/kvk getRulerRule): for two weeks after a KvK
 * one kingdom won on both preparation and battle, only a High King from the winning kingdom,
 * set on both kingdoms of the match; otherwise only a King.
 *
 *  GET  Anyone: { rule, ruleError, ruler } — ruler is { kind, playerId, until, termEnded } or null.
 *  PUT  God: { kingPlayerId } | { highKingPlayerId } | { clear: true }
 *       Sets the ruler. Any change revokes the King keys of the kingdoms it applies to.
 *  POST God: generates a new King key for the current King / High King and returns it once; the old
 *       one stops working. A High King's key belongs to their own kingdom (the KvK winner): the King
 *       features there, and the Jail of both kingdoms (utils/accessServer). Keys stop working when
 *       the term ends.
 */

const fail = (status: number, error: string) => NextResponse.json({ status: 'error', error }, { status });

const MIGRATION_HINT =
  'The kingdom table has no "rulerUntil" column yet: run in Supabase: alter table kingdom add column "rulerUntil" timestamptz;';
const dbFail = (error: { message: string }) =>
  fail(500, /rulerUntil/.test(error.message) ? MIGRATION_HINT : error.message);

const parseKingdomId = async (ctx: { params: Promise<{ kingdomId: string }> }) => {
  const kingdomId = Number((await ctx.params).kingdomId);
  return Number.isInteger(kingdomId) && kingdomId > 0 ? kingdomId : null;
};

async function authorize(ctx: { params: Promise<{ kingdomId: string }> }) {
  const kingdomId = await parseKingdomId(ctx);
  if (kingdomId === null) return { error: fail(400, 'Invalid kingdom') };
  if (!(await getAccess()).god) return { error: fail(403, 'Only the editor (god mode) can change the King') };
  const db = getSupabaseAdmin();
  if (!db) return { error: fail(500, 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server') };
  return { kingdomId, db };
}

async function loadRule(db: SupabaseClient, kingdomId: number): Promise<{ rule: RulerRule; seasonName: string }> {
  const seasons = await getSeasons(db);
  const last = await getLastKvkMatch(db, kingdomId, seasons);
  const rule = getRulerRule(last ? [last] : [], seasons);
  const seasonName =
    rule.kind === 'highKing'
      ? seasonTitle(
          seasons.find((s) => s.id === rule.seasonId),
          rule.seasonId
        )
      : '';
  return { rule, seasonName };
}

interface KingdomRow {
  id: number;
  kingPlayerId: number | null;
  highKingPlayerId: number | null;
  rulerUntil?: string | null;
}

export async function GET(_request: NextRequest, ctx: { params: Promise<{ kingdomId: string }> }) {
  const kingdomId = await parseKingdomId(ctx);
  if (kingdomId === null) return fail(400, 'Invalid kingdom');
  const db = getSupabaseAdmin();
  if (!db) return fail(500, 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server');

  let rule: RulerRule = { kind: 'king' };
  let ruleError: string | null = null;
  try {
    rule = (await loadRule(db, kingdomId)).rule;
  } catch (error) {
    ruleError = error instanceof Error ? error.message : 'Failed to load the KvK results';
  }

  // During a High King's term, the other kingdom of the match may hold it when ours isn't tracked
  const ids = rule.kind === 'highKing' ? [rule.fromKingdom, rule.otherKingdom] : [kingdomId];
  const { data, error } = await db.from('kingdom').select('*').in('id', ids);
  if (error) return fail(500, error.message);
  const rows = (data ?? []) as KingdomRow[];
  const own = rows.find((r) => Number(r.id) === kingdomId);
  const shared =
    rule.kind === 'highKing' ? rows.find((r) => r.highKingPlayerId != null && Number(r.id) !== kingdomId) : undefined;

  const ruler = own?.kingPlayerId
    ? { kind: 'king' as const, playerId: Number(own.kingPlayerId), until: own.rulerUntil ?? null }
    : own?.highKingPlayerId
      ? { kind: 'highKing' as const, playerId: Number(own.highKingPlayerId), until: own.rulerUntil ?? null }
      : shared
        ? { kind: 'highKing' as const, playerId: Number(shared.highKingPlayerId), until: shared.rulerUntil ?? null }
        : null;

  const termEnded = ruler?.until != null && new Date(ruler.until).getTime() <= Date.now();
  return NextResponse.json({
    status: 'success',
    data: { rule, ruleError, ruler: ruler && { ...ruler, termEnded } },
  });
}

export async function PUT(request: NextRequest, ctx: { params: Promise<{ kingdomId: string }> }) {
  const auth = await authorize(ctx);
  if ('error' in auth) return auth.error;
  const { kingdomId, db } = auth;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const kingPlayerId = body?.kingPlayerId != null ? Number(body.kingPlayerId) : null;
  const highKingPlayerId = body?.highKingPlayerId != null ? Number(body.highKingPlayerId) : null;
  const clear = body?.clear === true;
  if (!clear && (kingPlayerId === null) === (highKingPlayerId === null)) {
    return fail(400, 'Send either kingPlayerId or highKingPlayerId (or clear)');
  }

  let rule: RulerRule;
  let seasonName: string;
  try {
    ({ rule, seasonName } = await loadRule(db, kingdomId));
  } catch (error) {
    return fail(503, `Couldn't check the KvK results: ${error instanceof Error ? error.message : 'failed'}`);
  }

  // Kingdoms this change applies to: a High King rules both kingdoms of the match
  const kingdomIds = rule.kind === 'highKing' ? [rule.fromKingdom, rule.otherKingdom] : [kingdomId];
  let update: { kingPlayerId: number | null; highKingPlayerId: number | null; rulerUntil: string | null };

  if (clear) {
    update = { kingPlayerId: null, highKingPlayerId: null, rulerUntil: null };
  } else {
    const rulerId = (kingPlayerId ?? highKingPlayerId) as number;
    if (!Number.isInteger(rulerId)) return fail(400, 'Invalid player');
    const { data: player } = await db.from('player').select('id, kingdomId').eq('id', rulerId).maybeSingle();
    if (!player) return fail(404, 'Player not found');
    const playerKingdom = Number(player.kingdomId);

    if (kingPlayerId !== null) {
      if (rule.kind === 'highKing') {
        return fail(
          400,
          `Kingdom ${rule.fromKingdom} won ${seasonName} on preparation and battle: only a High King from kingdom ${rule.fromKingdom} until ${rule.until.slice(0, 10)}`
        );
      }
      if (playerKingdom !== kingdomId) return fail(400, `The King must be a player of kingdom ${kingdomId}`);
      update = { kingPlayerId, highKingPlayerId: null, rulerUntil: kingTermEnd() };
    } else {
      if (rule.kind !== 'highKing') {
        return fail(400, 'A High King is only set when a kingdom won both preparation and battle of the last KvK');
      }
      if (playerKingdom !== rule.fromKingdom) {
        return fail(400, `The High King must be a player of kingdom ${rule.fromKingdom}, the winner of ${seasonName}`);
      }
      update = { kingPlayerId: null, highKingPlayerId, rulerUntil: rule.until };
    }
  }

  // Kingdoms we don't track have no row: the update just skips them
  const { data, error } = await db.from('kingdom').update(update).in('id', kingdomIds).select('*');
  if (error) return dbFail(error);
  if (!data?.some((row) => Number(row.id) === kingdomId) && rule.kind !== 'highKing') {
    return fail(404, 'Kingdom not found');
  }

  // New ruler: the previous King's key must stop working
  const { error: revokeError } = await db.from('kingdom_king_key').delete().in('kingdomId', kingdomIds);
  if (revokeError) console.error('[kingdoms/king] Revoking the King key failed:', revokeError.message);

  return NextResponse.json({ status: 'success', data: data?.find((row) => Number(row.id) === kingdomId) ?? null });
}

export async function POST(_request: NextRequest, ctx: { params: Promise<{ kingdomId: string }> }) {
  const auth = await authorize(ctx);
  if ('error' in auth) return auth.error;
  const { kingdomId, db } = auth;

  const { data: kingdom, error: readError } = await db.from('kingdom').select('*').eq('id', kingdomId).maybeSingle();
  if (readError) return fail(500, readError.message);
  const row = kingdom as KingdomRow | null;
  const rulerId = row?.kingPlayerId ?? row?.highKingPlayerId;
  if (!row || rulerId == null) return fail(400, 'Set a King or a High King first');
  if (row.rulerUntil && new Date(row.rulerUntil).getTime() <= Date.now()) {
    return fail(400, "The ruler's term has ended: set a new King or High King first");
  }

  // A King's key is for this kingdom; a High King's for their own kingdom (the KvK winner)
  let keyKingdomId = kingdomId;
  if (row.highKingPlayerId != null) {
    const { data: player } = await db.from('player').select('kingdomId').eq('id', row.highKingPlayerId).maybeSingle();
    if (!player) return fail(404, 'High King not found');
    keyKingdomId = Number(player.kingdomId);
  }

  const key = newKingKey();
  const { error } = await db
    .from('kingdom_king_key')
    .upsert(
      { kingdomId: keyKingdomId, key_hash: hashKingKey(key), created_at: new Date().toISOString() },
      { onConflict: 'kingdomId' }
    );
  if (error) return fail(500, error.message);

  return NextResponse.json({ status: 'success', data: { key, kingdomId: keyKingdomId } });
}
