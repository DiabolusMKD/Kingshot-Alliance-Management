import { NextRequest } from 'next/server';
import {
  authorizeLeadership,
  detailColumns,
  countSpecialApproved,
  dbFail,
  fail,
  getCurrentTransferNumber,
  getKingdomCap,
  ok,
  parseMysticTrial,
  playerColumns,
  toCandidate,
} from '@/utils/transfersServer';
import { AllianceTransfersData, TRANSFER_PASSES, TransferPass, parseCap } from '@/utils/transfers';

type Ctx = { params: Promise<{ allianceId: string }> };

/**
 * An alliance's transfer list (its leadership: Leader key, or god).
 *  GET                                   the list, the kingdom's and the internal Transfer Cap
 *  POST { player, mysticTrialScore, passType, passesNeeded, hasEnoughPasses, playerConfirmed,
 *         writtenInvite } adds a player (game data from fetchPlayerFromKingshot)
 *  PUT  { internalCap }                  leadership's own cap (null = none)
 */
export async function GET(_request: NextRequest, ctx: Ctx) {
  const auth = await authorizeLeadership((await ctx.params).allianceId);
  if ('error' in auth) return auth.error;
  const { db, allianceId, kingdomId } = auth;

  const [candidates, settings, kingdomCap, transferNumber] = await Promise.all([
    db.from('transfer_candidate').select('*').eq('allianceId', allianceId).order('power', { ascending: false }),
    db.from('alliance_transfer_settings').select('*').eq('allianceId', allianceId).maybeSingle(),
    getKingdomCap(db, kingdomId),
    getCurrentTransferNumber(kingdomId),
  ]);
  if (candidates.error) return dbFail(candidates.error);
  if (settings.error) return dbFail(settings.error);

  const data: AllianceTransfersData = {
    candidates: (candidates.data ?? []).map(toCandidate),
    kingdomCap,
    internalCap: settings.data?.internalCap != null ? Number(settings.data.internalCap) : null,
    transferNumber,
    specialApproved: await countSpecialApproved(db, kingdomId, transferNumber),
  };
  return ok(data);
}

export async function POST(request: NextRequest, ctx: Ctx) {
  const auth = await authorizeLeadership((await ctx.params).allianceId);
  if ('error' in auth) return auth.error;
  const { db, allianceId, kingdomId } = auth;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const columns = playerColumns(body?.player);
  if (typeof columns === 'string') return fail(400, columns);
  const mysticTrialScore = parseMysticTrial(body?.mysticTrialScore);
  if (mysticTrialScore === undefined) return fail(400, 'Invalid Mystic Trial score');
  const details = detailColumns(body ?? {});
  if (typeof details === 'string') return fail(400, details);
  // Only the ones filled in (null is the column's default anyway)
  const filled = Object.fromEntries(Object.entries(details).filter(([, value]) => value != null));
  const passType: TransferPass = TRANSFER_PASSES.includes(body?.passType as TransferPass)
    ? (body!.passType as TransferPass)
    : 'ordinary';
  if (columns.currentKingdomId == null) {
    return fail(
      400,
      `Couldn't tell which kingdom ${columns.name} is in: refresh the player from the game and try again`
    );
  }
  if (columns.currentKingdomId === kingdomId) {
    return fail(400, `${columns.name} is already in Kingdom ${kingdomId}: transfers are for players of other kingdoms`);
  }

  const { data: existing } = await db
    .from('transfer_candidate')
    .select('id')
    .eq('allianceId', allianceId)
    .eq('playerId', columns.playerId as string)
    .maybeSingle();
  if (existing) return fail(409, `${columns.name} (${columns.playerId}) is already on the list`);

  const { data, error } = await db
    .from('transfer_candidate')
    .insert({ ...columns, ...filled, allianceId, kingdomId, mysticTrialScore, passType })
    .select('*')
    .single();
  if (error) return dbFail(error);
  return ok(toCandidate(data));
}

export async function PUT(request: NextRequest, ctx: Ctx) {
  const auth = await authorizeLeadership((await ctx.params).allianceId);
  if ('error' in auth) return auth.error;
  const { db, allianceId } = auth;

  const body = (await request.json().catch(() => null)) as { internalCap?: unknown } | null;
  const internalCap = parseCap(body?.internalCap);
  if (internalCap === undefined) return fail(400, 'Invalid Transfer Cap');

  const { error } = await db
    .from('alliance_transfer_settings')
    .upsert({ allianceId, internalCap, updated_at: new Date().toISOString() }, { onConflict: 'allianceId' });
  if (error) return dbFail(error);
  return ok({ internalCap });
}
