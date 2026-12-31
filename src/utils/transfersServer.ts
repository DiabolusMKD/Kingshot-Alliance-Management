/**
 * Server side of Transfers (see transfers.ts): who may do what, and shared reads.
 * Service role only: import from route handlers.
 */
import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin } from './supabaseAdmin';
import { canLead, canRule, getAccess } from './accessServer';
import { TRANSFER_CHECKS, TransferCandidate, TransferPlayerData } from './transfers';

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
  // A foreign High King has no King key for this kingdom (see resolveKingKeyHash)
  if (!canRule(await getAccess(), kingdomId)) {
    return { error: fail(403, `Only the Transfer Manager (King) of Kingdom ${kingdomId} can manage its transfers`) };
  }
  const db = getSupabaseAdmin();
  if (!db) return { error: fail(500, 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server') };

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
  passesNeeded: row.passesNeeded != null ? Number(row.passesNeeded) : null,
  hasEnoughPasses: row.hasEnoughPasses != null ? !!row.hasEnoughPasses : null,
  playerConfirmed: row.playerConfirmed != null ? !!row.playerConfirmed : null,
  writtenInvite: row.writtenInvite != null ? !!row.writtenInvite : null,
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

/** A whole number from a request (Mystic Trial score, passes): the number, null (unknown) or undefined (invalid) */
export function parseMysticTrial(value: unknown): number | null | undefined {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
}

/** Yes / No from a request: true, false, null (not filled in) or undefined (invalid) */
export function parseYesNo(value: unknown): boolean | null | undefined {
  if (value === null || value === '') return null;
  return typeof value === 'boolean' ? value : undefined;
}

/**
 * Passes needed and the Yes / No checks present in a request body, as columns; an error message
 * when one is invalid. Only the fields sent are returned (a missing field stays as it is).
 */
export function detailColumns(body: Record<string, unknown>): Record<string, unknown> | string {
  const columns: Record<string, unknown> = {};
  if (body.passesNeeded !== undefined) {
    const passesNeeded = parseMysticTrial(body.passesNeeded);
    if (passesNeeded === undefined) return 'Invalid number of Transfer Passes';
    columns.passesNeeded = passesNeeded;
  }
  for (const check of TRANSFER_CHECKS) {
    if (body[check.key] === undefined) continue;
    const value = parseYesNo(body[check.key]);
    if (value === undefined) return `Invalid value for "${check.label}"`;
    columns[check.key] = value;
  }
  return columns;
}
