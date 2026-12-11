import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/utils/supabaseAdmin';
import { KingshotNetError, getKingdomInfo, getKingdomMatches, getSeasons } from '@/utils/kvkServer';

const fail = (status: number, error: string) => NextResponse.json({ status: 'error', error }, { status });

/**
 * The Kingdom page's KvK data: the kingdom's info (open date, languages, exclusive), every KvK
 * season (for the next KvK) and the kingdom's matches, newest first. Read from our database;
 * kingshot.net is only called for what's missing or due (see kvkServer).
 */
export async function GET(_request: NextRequest, ctx: { params: Promise<{ kingdomId: string }> }) {
  const kingdomId = Number((await ctx.params).kingdomId);
  if (!Number.isInteger(kingdomId) || kingdomId <= 0) return fail(400, 'Invalid kingdom');
  const db = getSupabaseAdmin();
  if (!db) return fail(500, 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server');

  try {
    const seasons = await getSeasons(db);
    // Info and matches each fail on their own: one missing shouldn't hide the other
    const [info, matches] = await Promise.allSettled([
      getKingdomInfo(db, kingdomId),
      getKingdomMatches(db, kingdomId, seasons),
    ]);
    const errorOf = (r: PromiseSettledResult<unknown>) =>
      r.status === 'rejected' ? (r.reason instanceof Error ? r.reason.message : 'Failed') : null;
    return NextResponse.json({
      status: 'success',
      data: {
        seasons,
        info: info.status === 'fulfilled' ? info.value : null,
        infoError: errorOf(info),
        matches: matches.status === 'fulfilled' ? matches.value : [],
        matchesError: errorOf(matches),
      },
    });
  } catch (error) {
    return fail(
      error instanceof KingshotNetError ? error.status : 500,
      error instanceof Error ? error.message : 'Failed'
    );
  }
}
