import { NextRequest, NextResponse } from 'next/server';
import { getMightpulseKingdomAlliances, MightpulseError } from '@/utils/mightpulse';

/**
 * The kingdom's alliances in the game (MightPulse's alliance power leaderboard, top 100),
 * for picking which ones to add. The token stays on the server; no players are pulled.
 */
export async function GET(_request: NextRequest, ctx: { params: Promise<{ kingdomId: string }> }) {
  const { kingdomId } = await ctx.params;
  const kingdom = Number(kingdomId);
  if (!Number.isInteger(kingdom) || kingdom <= 0) {
    return NextResponse.json({ ok: false, error: 'invalid_kingdom', message: 'Invalid kingdom' }, { status: 400 });
  }

  try {
    const { alliances, capturedAt } = await getMightpulseKingdomAlliances(kingdom);
    return NextResponse.json({
      ok: true,
      capturedAt,
      alliances: alliances.map((a) => ({
        rank: a.rank,
        aid: a.aid,
        tag: a.abbr,
        name: a.name,
        power: a.score,
        memberCount: a.member_count ?? null,
        leaderName: a.leader_name ?? null,
      })),
    });
  } catch (err) {
    if (err instanceof MightpulseError) {
      const message =
        err.status === 404 ? `Kingdom ${kingdom} isn't known to MightPulse.` : `MightPulse: ${err.message}`;
      return NextResponse.json({ ok: false, error: err.code ?? 'error', message }, { status: err.status });
    }
    console.error('[api/kingdoms/alliances] Unexpected error:', err);
    return NextResponse.json({ ok: false, error: 'error', message: 'Failed to load the alliances' }, { status: 500 });
  }
}
