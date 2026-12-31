import { NextRequest } from 'next/server';
import { authorizeLeadership, dbFail, fail, getCurrentTransferNumber, ok } from '@/utils/transfersServer';

/**
 * Submits the alliance's picked players (Add to transfer) to the Transfer Manager, for the
 * running or next transfer (leadership).
 */
export async function POST(_request: NextRequest, ctx: { params: Promise<{ allianceId: string }> }) {
  const auth = await authorizeLeadership((await ctx.params).allianceId);
  if ('error' in auth) return auth.error;
  const { db, allianceId, kingdomId } = auth;

  const now = new Date().toISOString();
  const { data, error } = await db
    .from('transfer_candidate')
    .update({
      status: 'submitted',
      selected: false,
      submittedAt: now,
      decidedAt: null,
      transferNumber: await getCurrentTransferNumber(kingdomId),
      updated_at: now,
    })
    .eq('allianceId', allianceId)
    .eq('status', 'draft')
    .eq('selected', true)
    .select('id');
  if (error) return dbFail(error);
  if (!data?.length) return fail(400, 'Pick players with "Add to transfer" first');
  return ok({ submitted: data.length });
}
