import { NextRequest } from 'next/server';
import {
  authorizeTransferManager,
  countSpecialApproved,
  dbFail,
  fail,
  getCurrentTransferNumber,
  getKingdomCap,
  ok,
  toCandidate,
} from '@/utils/transfersServer';
import { KingdomTransfersData, parseCap } from '@/utils/transfers';

type Ctx = { params: Promise<{ kingdomId: string }> };

/**
 * The kingdom's transfer requests (Transfer Manager: King key, or god).
 *  GET ?transfer=n       the players the alliances submitted for that transfer (default: the
 *                        running or next one), with the alliance sending them
 *  PUT { transferCap }   the Transfer Cap (null = none)
 */
export async function GET(request: NextRequest, ctx: Ctx) {
  const auth = await authorizeTransferManager((await ctx.params).kingdomId);
  if ('error' in auth) return auth.error;
  const { db, kingdomId } = auth;

  const [currentTransferNumber, transferCap, numbers] = await Promise.all([
    getCurrentTransferNumber(kingdomId),
    getKingdomCap(db, kingdomId),
    db.from('transfer_candidate').select('"transferNumber"').eq('kingdomId', kingdomId).neq('status', 'draft'),
  ]);
  if (numbers.error) return dbFail(numbers.error);

  const asked = request.nextUrl.searchParams.get('transfer');
  const transferNumber = asked != null && /^\d+$/.test(asked) ? Number(asked) : currentTransferNumber;
  const transferNumbers = [
    ...new Set(
      (numbers.data ?? [])
        .map((row) => (row.transferNumber != null ? Number(row.transferNumber) : null))
        .filter((n): n is number => n != null)
        .concat(currentTransferNumber != null ? [currentTransferNumber] : [])
    ),
  ].sort((a, b) => b - a);

  let query = db
    .from('transfer_candidate')
    .select('*, alliance:allianceId (nameTag, name)')
    .eq('kingdomId', kingdomId)
    .neq('status', 'draft')
    .order('power', { ascending: false });
  query = transferNumber == null ? query.is('transferNumber', null) : query.eq('transferNumber', transferNumber);
  const { data, error } = await query;
  if (error) return dbFail(error);

  const result: KingdomTransfersData = {
    candidates: (data ?? []).map((row) => {
      const alliance = (row.alliance ?? {}) as { nameTag?: string; name?: string };
      return {
        ...toCandidate(row),
        allianceTag: String(alliance.nameTag ?? '?'),
        allianceName: String(alliance.name ?? ''),
      };
    }),
    transferCap,
    transferNumber,
    currentTransferNumber,
    transferNumbers,
    specialApproved: await countSpecialApproved(db, kingdomId, transferNumber),
  };
  return ok(result);
}

export async function PUT(request: NextRequest, ctx: Ctx) {
  const auth = await authorizeTransferManager((await ctx.params).kingdomId);
  if ('error' in auth) return auth.error;
  const { db, kingdomId } = auth;

  const body = (await request.json().catch(() => null)) as { transferCap?: unknown } | null;
  const transferCap = parseCap(body?.transferCap);
  if (transferCap === undefined) return fail(400, 'Invalid Transfer Cap');

  const { error } = await db
    .from('kingdom_transfer_settings')
    .upsert({ kingdomId, transferCap, updated_at: new Date().toISOString() }, { onConflict: 'kingdomId' });
  if (error) return dbFail(error);
  return ok({ transferCap });
}
