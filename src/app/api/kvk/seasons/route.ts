import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/utils/supabaseAdmin';
import { getAccess } from '@/utils/accessServer';
import { KingshotNetError, getSeasons, syncSeasons } from '@/utils/kvkServer';

const fail = (status: number, error: string) => NextResponse.json({ status: 'error', error }, { status });

const statusOf = (error: unknown) => (error instanceof KingshotNetError ? error.status : 500);
const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Failed');

/** GET: the saved KvK seasons, newest first (fetched from kingshot.net when there are none yet) */
export async function GET() {
  const db = getSupabaseAdmin();
  if (!db) return fail(500, 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server');
  try {
    return NextResponse.json({ status: 'success', data: await getSeasons(db) });
  } catch (error) {
    return fail(statusOf(error), messageOf(error));
  }
}

/** POST (god only): fetches every season from kingshot.net and saves the new ones */
export async function POST() {
  if (!(await getAccess()).god) return fail(403, 'Only the editor (god mode) can fetch the KvK seasons');
  const db = getSupabaseAdmin();
  if (!db) return fail(500, 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server');
  try {
    const result = await syncSeasons(db);
    return NextResponse.json({ status: 'success', data: { ...result, seasons: await getSeasons(db) } });
  } catch (error) {
    return fail(statusOf(error), messageOf(error));
  }
}
