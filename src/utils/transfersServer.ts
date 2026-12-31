/**
 * Server side of Transfers (see transfers.ts): who may do what, and shared reads.
 * Service role only: import from route handlers.
 */
import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin } from './supabaseAdmin';
import { canLead, canRule, getAccess } from './accessServer';
import { TransferCandidate, TransferPlayerData } from './transfers';

export const fail = (status: number, error: string) => NextResponse.json({ status: 'error', error }, { status });
export const ok = (data: unknown) => NextResponse.json({ status: 'success', data });

/** A database error, with what to do when the transfer tables aren't there yet */
export function dbFail(error: { message: string }) {
  if (/transfer_candidate|transfer_settings/.test(error.message) && /exist|schema cache/i.test(error.message)) {
    return fail(500, 'The transfer tables are missing: run sql/transfers.sql in Supabase first.');
  }
  return fail(500, error.message);
}

type Db = SupabaseClient;

/** The alliance's leadership (Leader key) or god; returns the alliance's kingdom */
export async function authorizeLeadership(
  allianceIdParam: string
): Promise<{ error: NextResponse } | { db: Db; allianceId: number; kingdomId: number }> {
  const allianceId = Number(allianceIdParam);
  if (!Number.isInteger(allianceId) || allianceId <= 0) return { error: fail(400, 'Invalid alliance') };
  if (!canLead(await getAccess(), allianceId)) {
    return { error: fail(403, "Only the alliance's leadership (Leader link) can manage its transfers") };
  }
  const db = getSupabaseAdmin();
  if (!db) return { error: fail(500, 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server') };
  const { data: alliance } = await db.from('alliance').select('id, kingdomId').eq('id', allianceId).maybeSingle();
  if (!alliance) return { error: fail(404, 'Alliance not found') };
  return { db, allianceId, kingdomId: Number(alliance.kingdomId) };
}

/** The kingdom's Transfer Manager (King key) or god */
export async function authorizeTransferManager(
  kingdomIdParam: string
): Promise<{ error: NextResponse } | { db: Db; kingdomId: number }> {
  const kingdomId = Number(kingdomIdParam);
  if (!Number.isInteger(kingdomId) || kingdomId <= 0) return { error: fail(400, 'Invalid kingdom') };
  const access = await getAccess();
  if (!canRule(access, kingdomId)) {
    return { error: fail(403, `Only the Transfer Manager (King) of Kingdom ${kingdomId} can manage its transfers`) };
  }
  const db = getSupabaseAdmin();
  if (!db) return { error: fail(500, 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server') };

  // A High King manages only their own kingdom's transfers: not those of a kingdom they rule
  // after a KvK (whose own King key may still be around while the High King is set there)
  if (!access.god && access.highKing) {
    const { data: kingdom } = await db.from('kingdom').select('highKingPlayerId').eq('id', kingdomId).maybeSingle();
    const { data: highKing } = kingdom?.highKingPlayerId
      ? await db.from('player').select('kingdomId').eq('id', kingdom.highKingPlayerId).maybeSingle()
      : { data: null };
    if (!highKing || Number(highKing.kingdomId) !== kingdomId) {
      return {
        error: fail(403, `A High King from another kingdom can't manage the transfers of Kingdom ${kingdomId}`),
      };
    }
  }
  return { db, kingdomId };
}

/** The running or next transfer's number (kingshot.net events), null when unavailable */
export async function getCurrentTransferNumber(kingdomId: number): Promise<number | null> {
  try {
    const response = await fetch(`https://kingshot.net/api/events?kingdom=${kingdomId}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'kingshot-alliance-management/1.0' },
      next: { revalidate: 60 },
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { transfer?: { eventNumber?: unknown } };
    const n = Number(body.transfer?.eventNumber);
    return Number.isInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

export async function getKingdomCap(db: Db, kingdomId: number): Promise<number | null> {
  const { data } = await db
    .from('kingdom_transfer_settings')
    .select('"transferCap"')
    .eq('kingdomId', kingdomId)
    .maybeSingle();
  return data?.transferCap != null ? Number(data.transferCap) : null;
}

/** Special Transfer Passes approved in the kingdom for that transfer (optionally not counting one) */
export async function countSpecialApproved(
  db: Db,
  kingdomId: number,
  transferNumber: number | null,
  exceptId?: number
): Promise<number> {
  let query = db
    .from('transfer_candidate')
    .select('id', { count: 'exact', head: true })
    .eq('kingdomId', kingdomId)
    .eq('status', 'approved')
    .eq('passType', 'special');
  query = transferNumber == null ? query.is('transferNumber', null) : query.eq('transferNumber', transferNumber);
  if (exceptId != null) query = query.neq('id', exceptId);
  const { count } = await query;
  return count ?? 0;
}

/** Normalizes a candidate row (bigints arrive as numbers or strings) */
export const toCandidate = (row: Record<string, unknown>): TransferCandidate => ({
  ...(row as unknown as TransferCandidate),
  id: Number(row.id),
  allianceId: Number(row.allianceId),
  kingdomId: Number(row.kingdomId),
  playerId: String(row.playerId),
  power: row.power != null ? Number(row.power) : null,
  mysticTrialScore: row.mysticTrialScore != null ? Number(row.mysticTrialScore) : null,
  currentKingdomId: row.currentKingdomId != null ? Number(row.currentKingdomId) : null,
  transferNumber: row.transferNumber != null ? Number(row.transferNumber) : null,
});

const text = (value: unknown, max = 300) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
const whole = (value: unknown) => {
  const n = Number(value);
  return value != null && value !== '' && Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
};

/** The columns a player's game data fills, or an error message */
export function playerColumns(input: unknown): Record<string, unknown> | string {
  const player = input as Partial<TransferPlayerData> | null;
  const playerId = player?.playerId != null ? String(player.playerId).trim() : '';
  if (!/^\d{1,20}$/.test(playerId)) return 'Invalid player id';
  const alliance = player?.alliance && typeof player.alliance === 'object' ? player.alliance : null;
  return {
    playerId,
    name: text(player?.name, 100) ?? 'Unknown',
    profilePhoto: text(player?.profilePhoto, 1000),
    levelImage: text(player?.levelImage, 1000),
    level: whole(player?.level),
    power: whole(player?.power),
    currentKingdomId: whole(player?.kingdom) || null,
    currentAllianceTag: alliance ? text(String(alliance.tag ?? ''), 10) : null,
    currentAllianceName: alliance ? text(String(alliance.name ?? ''), 100) : null,
  };
}

/** A Mystic Trial score from a request: a whole number, null (unknown) or undefined (invalid) */
export function parseMysticTrial(value: unknown): number | null | undefined {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
}
