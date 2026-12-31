import { NextRequest } from 'next/server';
import {
  authorizeTransferManager,
  countSpecialApproved,
  dbFail,
  fail,
  getKingdomCap,
  ok,
  toCandidate,
} from '@/utils/transfersServer';
import { MAX_SPECIAL_PASSES, TRANSFER_PASSES, TransferPass } from '@/utils/transfers';

const DECISIONS = ['approved', 'rejected', 'submitted'] as const;
type Decision = (typeof DECISIONS)[number];

/**
 * The Transfer Manager's decision on a submitted player. FFA players (Free for all) aren't
 * decided: they transfer on their own and are listed for tracking only.
 *  PATCH { status: approved | rejected | submitted (undo), passType }
 * An ordinary player over the Transfer Cap can't be approved (mark the Special Transfer Pass);
 * at most MAX_SPECIAL_PASSES Special Transfer Passes are approved per transfer.
 */
export async function PATCH(
  request: NextRequest,
  ctx: { params: Promise<{ kingdomId: string; candidateId: string }> }
) {
  const params = await ctx.params;
  const auth = await authorizeTransferManager(params.kingdomId);
  if ('error' in auth) return auth.error;
  const { db, kingdomId } = auth;

  const id = Number(params.candidateId);
  if (!Number.isInteger(id) || id <= 0) return fail(400, 'Invalid player');
  const { data: row, error: readError } = await db
    .from('transfer_candidate')
    .select('*')
    .eq('id', id)
    .eq('kingdomId', kingdomId)
    .maybeSingle();
  if (readError) return dbFail(readError);
  if (!row || row.status === 'draft') return fail(404, 'This player was not submitted');
  const candidate = toCandidate(row);

  const body = (await request.json().catch(() => null)) as { status?: unknown; passType?: unknown } | null;
  let status = (body?.status ?? candidate.status) as Decision;
  if (!DECISIONS.includes(status)) return fail(400, 'Invalid decision');
  const passType = (body?.passType ?? candidate.passType) as TransferPass;
  if (!TRANSFER_PASSES.includes(passType)) return fail(400, 'Invalid pass type');

  // FFA players transfer on their own (with the passes they need): listed for tracking only
  if (passType === 'ffa') {
    if (body?.status === 'approved' || body?.status === 'rejected') {
      return fail(
        400,
        `${candidate.name} has an FFA pass: they transfer on their own with the required passes, there's nothing to approve or reject`
      );
    }
    status = 'submitted';
  }

  if (status === 'approved') {
    const cap = await getKingdomCap(db, kingdomId);
    if (passType === 'ordinary' && cap != null && candidate.power != null && candidate.power > cap) {
      return fail(
        400,
        `${candidate.name} is over the Transfer Cap (${cap.toLocaleString('en-US')}): mark a Special Transfer Pass or reject`
      );
    }
    if (passType === 'special') {
      const used = await countSpecialApproved(db, kingdomId, candidate.transferNumber, candidate.id);
      if (used >= MAX_SPECIAL_PASSES) {
        return fail(400, `All ${MAX_SPECIAL_PASSES} Special Transfer Passes of this transfer are already approved`);
      }
    }
  }

  const now = new Date().toISOString();
  const { data, error } = await db
    .from('transfer_candidate')
    .update({ status, passType, decidedAt: status === 'submitted' ? null : now, updated_at: now })
    .eq('id', id)
    .select('*')
    .single();
  if (error) return dbFail(error);
  return ok(toCandidate(data));
}
