import { NextRequest } from 'next/server';
import {
  authorizeLeadership,
  detailColumns,
  dbFail,
  fail,
  ok,
  parseMysticTrial,
  playerColumns,
  toCandidate,
} from '@/utils/transfersServer';
import { TRANSFER_PASSES, TransferPass } from '@/utils/transfers';

type Ctx = { params: Promise<{ allianceId: string; candidateId: string }> };

async function load(ctx: Ctx) {
  const params = await ctx.params;
  const auth = await authorizeLeadership(params.allianceId);
  if ('error' in auth) return auth;
  const id = Number(params.candidateId);
  if (!Number.isInteger(id) || id <= 0) return { error: fail(400, 'Invalid player') };
  const { data, error } = await auth.db
    .from('transfer_candidate')
    .select('*')
    .eq('id', id)
    .eq('allianceId', auth.allianceId)
    .maybeSingle();
  if (error) return { error: dbFail(error) };
  if (!data) return { error: fail(404, 'Player not on the list') };
  return { ...auth, candidate: toCandidate(data) };
}

/**
 * One player of the alliance's transfer list (leadership). Editable at any time:
 *  PATCH { selected, passType, mysticTrialScore, passesNeeded, hasEnoughPasses, playerConfirmed,
 *          writtenInvite, withdraw, player }
 *    - a new pass type on a submitted / decided player sends it back to the Transfer Manager
 *    - withdraw: back to the list (not submitted)
 *    - player: fresh data from the game
 *  DELETE  removes the player from the list (and the database)
 */
export async function PATCH(request: NextRequest, ctx: Ctx) {
  const loaded = await load(ctx);
  if ('error' in loaded) return loaded.error;
  const { db, candidate } = loaded;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return fail(400, 'Nothing to change');
  const update: Record<string, unknown> = {};

  if (body.selected !== undefined) update.selected = !!body.selected;
  if (body.mysticTrialScore !== undefined) {
    const mysticTrialScore = parseMysticTrial(body.mysticTrialScore);
    if (mysticTrialScore === undefined) return fail(400, 'Invalid Mystic Trial score');
    update.mysticTrialScore = mysticTrialScore;
  }
  const details = detailColumns(body);
  if (typeof details === 'string') return fail(400, details);
  Object.assign(update, details);
  if (body.passType !== undefined) {
    if (!TRANSFER_PASSES.includes(body.passType as TransferPass)) return fail(400, 'Invalid pass type');
    update.passType = body.passType;
    // The Transfer Manager decided on the other pass: they decide again
    if (body.passType !== candidate.passType && candidate.status !== 'draft') {
      update.status = 'submitted';
      update.decidedAt = null;
    }
  }
  if (body.player !== undefined) {
    const columns = playerColumns(body.player);
    if (typeof columns === 'string') return fail(400, columns);
    if (columns.playerId !== candidate.playerId) return fail(400, 'That is another player');
    Object.assign(update, columns);
  }
  if (body.withdraw) {
    Object.assign(update, {
      status: 'draft',
      selected: false,
      submittedAt: null,
      decidedAt: null,
      transferNumber: null,
    });
  }
  if (Object.keys(update).length === 0) return fail(400, 'Nothing to change');

  const { data, error } = await db
    .from('transfer_candidate')
    .update({ ...update, updated_at: new Date().toISOString() })
    .eq('id', candidate.id)
    .select('*')
    .single();
  if (error) return dbFail(error);
  return ok(toCandidate(data));
}

export async function DELETE(_request: NextRequest, ctx: Ctx) {
  const loaded = await load(ctx);
  if ('error' in loaded) return loaded.error;
  const { error } = await loaded.db.from('transfer_candidate').delete().eq('id', loaded.candidate.id);
  if (error) return dbFail(error);
  return ok(null);
}
