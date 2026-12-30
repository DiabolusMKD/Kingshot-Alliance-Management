import { NextRequest, NextResponse } from 'next/server';

const API_URL = 'https://kingshot.net/api/events';

const fail = (status: number, error: string) => NextResponse.json({ status: 'error', error }, { status });

/**
 * A kingdom's events from kingshot.net (https://kingshot.net/docs#tag/events): the running or
 * next KvK and transfer, and one week of the kingdom's calendar. `?week=1..4` is a week of the
 * current four-week cycle (default: this week). kingshot.net caches it for a minute; so do we.
 */
export async function GET(request: NextRequest, ctx: { params: Promise<{ kingdomId: string }> }) {
  const kingdomId = Number((await ctx.params).kingdomId);
  if (!Number.isInteger(kingdomId) || kingdomId <= 0) return fail(400, 'Invalid kingdom');

  const weekParam = request.nextUrl.searchParams.get('week');
  const week = weekParam == null ? null : Number(weekParam);
  if (week != null && !(Number.isInteger(week) && week >= 1 && week <= 4)) {
    return fail(400, 'week must be 1, 2, 3 or 4');
  }

  const url = new URL(API_URL);
  url.searchParams.set('kingdom', String(kingdomId));
  if (week != null) url.searchParams.set('week', String(week));

  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'kingshot-alliance-management/1.0' },
      next: { revalidate: 60 },
    });
  } catch (error) {
    return fail(503, `Couldn't load the events: ${error instanceof Error ? error.message : 'network error'}`);
  }

  const body = (await response.json().catch(() => null)) as ({ error?: string } & Record<string, unknown>) | null;
  if (response.status === 429) {
    const retry = response.headers.get('Retry-After');
    return fail(429, `Too many requests to kingshot.net${retry ? `: try again in ${retry}s` : ''}`);
  }
  if (response.status === 404) return fail(404, body?.error ?? `Kingdom ${kingdomId} is not tracked by kingshot.net`);
  if (!response.ok || !body || !body.calendar) {
    return fail(response.status >= 400 ? response.status : 502, body?.error ?? `HTTP ${response.status}`);
  }
  return NextResponse.json(
    { status: 'success', data: body },
    { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=60' } }
  );
}
