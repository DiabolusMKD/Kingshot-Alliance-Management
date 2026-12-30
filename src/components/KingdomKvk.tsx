'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  KingdomInfo,
  KvkMatch,
  KvkResult,
  KvkSeason,
  battleDay,
  daysSince,
  getCurrentOrNextKvk,
  getKvkRecord,
  getKvkResult,
  kvkStart,
  seasonTitle,
  timeUntil,
} from '@/utils/kvk';
import { EventStatus, KingdomEvents, fetchKingdomEvents, statusDeadline } from '@/utils/kingshotEvents';
import { useCanEdit } from './EditMode';
import { useToast } from './Toast';
import styles from './KingdomKvk.module.css';

const PAGE_SIZE = 3;

interface KvkData {
  seasons: KvkSeason[];
  info: KingdomInfo | null;
  infoError: string | null;
  matches: KvkMatch[];
  matchesError: string | null;
}

const formatDate = (date: Date, withWeekday = false) =>
  date.toLocaleDateString('en-GB', {
    ...(withWeekday ? { weekday: 'short' } : {}),
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** "3 days" / "5 hours" / "< 1 hour" */
const formatLeft = (left: { days: number; hours: number }) =>
  left.days > 0 ? plural(left.days, 'day') : left.hours > 0 ? plural(left.hours, 'hour') : '< 1 hour';

/** Kingdom page: next KvK, kingdom age / languages / exclusive, and the KvK history (kingshot.net) */
export default function KingdomKvk({ kingdomId }: { kingdomId: number }) {
  const canEdit = useCanEdit();
  const toast = useToast();
  const [data, setData] = useState<KvkData | null>(null);
  // Live KvK / transfer phase (kingshot.net events); the saved seasons are the fallback
  const [events, setEvents] = useState<KingdomEvents | null>(null);
  const [eventsFailed, setEventsFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE_SIZE);
  const [isSyncing, setIsSyncing] = useState(false);
  // "Now" once per minute, so the countdown and the age stay current
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(
    async (isCurrent: () => boolean = () => true) => {
      try {
        const response = await fetch(`/api/kingdoms/${kingdomId}/kvk`, { cache: 'no-store' });
        const body = await response.json().catch(() => null);
        if (!response.ok || body?.status !== 'success') throw new Error(body?.error ?? `HTTP ${response.status}`);
        if (!isCurrent()) return;
        setData(body.data as KvkData);
        setError(null);
      } catch (err) {
        if (isCurrent()) setError(err instanceof Error ? err.message : 'Failed to load the KvK data');
      }
    },
    [kingdomId]
  );

  useEffect(() => {
    let isMounted = true;
    // Deferred so no state is set while the effect runs (only once the response is in)
    const timer = setTimeout(() => {
      load(() => isMounted);
      fetchKingdomEvents(kingdomId)
        .then((result) => isMounted && setEvents(result))
        .catch((err) => {
          console.warn('[kvk] Live KvK / transfer unavailable:', err);
          if (isMounted) setEventsFailed(true);
        });
    }, 0);
    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [load, kingdomId]);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const syncSeasons = async () => {
    setIsSyncing(true);
    try {
      const response = await fetch('/api/kvk/seasons', { method: 'POST' });
      const body = await response.json().catch(() => null);
      if (!response.ok || body?.status !== 'success') throw new Error(body?.error ?? `HTTP ${response.status}`);
      const { added, total } = body.data as { added: number; total: number };
      toast.success(
        added > 0 ? `${plural(added, 'new season')} saved (${total} in all)` : `No new seasons (${total} in all)`
      );
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to fetch the seasons');
    } finally {
      setIsSyncing(false);
    }
  };

  const seasonsById = useMemo(() => new Map((data?.seasons ?? []).map((s) => [s.id, s])), [data]);
  const record = useMemo(() => (data ? getKvkRecord(data.matches, kingdomId) : null), [data, kingdomId]);

  if (error && !data) {
    return (
      <section className={styles.section}>
        <h2 className={styles.title}>Kingdom versus Kingdom</h2>
        <p className={styles.error}>Couldn&apos;t load the KvK data: {error}</p>
      </section>
    );
  }

  const next = data ? getCurrentOrNextKvk(data.seasons, now) : null;
  const matches = data?.matches ?? [];
  const visible = matches.slice(0, shown);

  return (
    <section className={styles.section} aria-labelledby="kvkTitle">
      <div className={styles.header}>
        <div>
          <h2 id="kvkTitle" className={styles.title}>
            Kingdom versus Kingdom
          </h2>
        </div>
        {canEdit && (
          <button type="button" className={styles.syncButton} onClick={syncSeasons} disabled={isSyncing}>
            {isSyncing ? 'Fetching...' : 'Fetch KvK seasons'}
          </button>
        )}
      </div>

      {/* Stats */}
      <dl className={`${styles.stats} ${styles.liveStats}`}>
        {events ? (
          <LiveStatusTile kind="kvk" status={events.kvk} timestamp={events.timestamp} now={now} />
        ) : (
          <NextKvkTile next={next} now={now} isLoading={!data || !eventsFailed} />
        )}
        {events ? (
          <LiveStatusTile kind="transfer" status={events.transfer} timestamp={events.timestamp} now={now} />
        ) : (
          <div className={`${styles.stat} ${styles.statAccent}`}>
            <dt>Next Transfer</dt>
            <dd className={styles.statValue}>{eventsFailed ? '—' : '…'}</dd>
            {eventsFailed && <dd className={styles.statSub}>Not available right now</dd>}
          </div>
        )}
        <div className={styles.stat}>
          <dt>Kingdom Age</dt>
          <dd className={styles.statValue}>
            {!data ? '…' : data.info?.openTime ? plural(daysSince(new Date(data.info.openTime), now), 'day') : '—'}
          </dd>
          <dd className={styles.statSub}>
            {data?.info?.openTime
              ? `Opened ${formatDate(new Date(data.info.openTime))}`
              : (data?.infoError ?? (data ? 'Not listed yet' : ''))}
          </dd>
        </div>
        <div className={styles.stat}>
          <dt>Languages</dt>
          <dd className={styles.statValue}>{!data ? '…' : data.info?.languages || 'All'}</dd>
        </div>
        <div className={styles.stat}>
          <dt>Exclusive</dt>
          <dd className={styles.statValue}>
            {!data ? '…' : data.info?.isExclusive == null ? '—' : data.info.isExclusive ? 'Yes' : 'No'}
          </dd>
        </div>
      </dl>

      {/* Totals over every season with a known result */}
      {data && record && (
        <dl className={`${styles.stats} ${styles.recordStats}`}>
          <RecordTile label="Preparation wins" won={record.prep.won} lost={record.prep.lost} />
          <RecordTile label="Battle wins" won={record.battle.won} lost={record.battle.lost} />
        </dl>
      )}

      {/* History */}
      <div className={styles.historyHeader}>
        <h3 className={styles.subtitle}>
          KvK history{data && <span className={styles.count}> ({matches.length})</span>}
        </h3>
      </div>

      {!data ? (
        <p className={styles.muted}>Loading the KvK history...</p>
      ) : data.matchesError && matches.length === 0 ? (
        <p className={styles.error}>Couldn&apos;t load the KvK history: {data.matchesError}</p>
      ) : matches.length === 0 ? (
        <p className={styles.muted}>No KvK matches for Kingdom {kingdomId} yet.</p>
      ) : (
        <>
          <div className={styles.cards}>
            {visible.map((match) => (
              <MatchCard
                key={match.id}
                match={match}
                season={seasonsById.get(match.seasonId)}
                result={getKvkResult(match, kingdomId)}
                kingdomId={kingdomId}
              />
            ))}
          </div>
          {shown < matches.length && (
            <div className={styles.loadMoreRow}>
              <button type="button" className={styles.loadMore} onClick={() => setShown((n) => n + PAGE_SIZE)}>
                Load more ({Math.min(PAGE_SIZE, matches.length - shown)} of {matches.length - shown} left)
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function NextKvkTile({
  next,
  now,
  isLoading,
}: {
  next: ReturnType<typeof getCurrentOrNextKvk>;
  now: Date;
  isLoading: boolean;
}) {
  if (isLoading || !next) {
    return (
      <div className={`${styles.stat} ${styles.statAccent}`}>
        <dt>Next KvK</dt>
        <dd className={styles.statValue}>{isLoading ? '…' : '—'}</dd>
        {!isLoading && <dd className={styles.statSub}>Not scheduled yet</dd>}
      </div>
    );
  }

  const { season, phase } = next;
  const title = seasonTitle(season, season.id);
  if (phase === 'upcoming') {
    const start = kvkStart(season);
    const left = timeUntil(start, now);
    return (
      <div className={`${styles.stat} ${styles.statAccent}`}>
        <dt>Next KvK</dt>
        <dd className={styles.statValue}>
          {formatLeft(left)}
          {left.days > 0 && left.hours > 0 && <span className={styles.statUnit}> {left.hours}h</span>}
        </dd>
        <dd className={styles.statSub}>
          {title} starts {formatDate(start, true)}
        </dd>
      </div>
    );
  }

  const battle = battleDay(season);
  const left = timeUntil(battle, now);
  return (
    <div className={`${styles.stat} ${styles.statLive}`}>
      <dt>{title}</dt>
      <dd className={styles.statValue}>{phase === 'battle' ? 'Battle day' : 'Preparation'}</dd>
      <dd className={styles.statSub}>
        {phase === 'battle'
          ? `Today, ${formatDate(battle, true)}`
          : `Battle in ${formatLeft(left)} (${formatDate(battle, true)})`}
      </dd>
    </div>
  );
}

const NEXT_PHASE: Record<string, string> = {
  preparation: 'Battle',
  battle: 'Ends',
  'pre-transfer': 'Next phase',
  invitational: 'Next phase',
  open: 'Closes',
};

/**
 * The running or next KvK / transfer, live from kingshot.net: a countdown to the next one, or
 * the running phase and when the next phase starts
 */
function LiveStatusTile({
  kind,
  status,
  timestamp,
  now,
}: {
  kind: 'kvk' | 'transfer';
  status: EventStatus;
  timestamp: string;
  now: Date;
}) {
  const deadline = new Date(statusDeadline(status, timestamp));
  const left = timeUntil(deadline, now);
  const name = kind === 'kvk' ? 'KvK' : 'Transfer';
  const leftText = (
    <>
      {formatLeft(left)}
      {left.days > 0 && left.hours > 0 && <span className={styles.statUnit}> {left.hours}h</span>}
    </>
  );

  if (status.phase === 'countdown') {
    return (
      <div className={`${styles.stat} ${styles.statAccent}`}>
        <dt>{kind === 'kvk' ? 'Next KvK' : 'Next Transfer'}</dt>
        <dd className={styles.statValue}>{leftText}</dd>
        <dd className={styles.statSub}>
          {name} #{status.eventNumber} {kind === 'kvk' ? 'starts' : 'opens'} {formatDate(deadline, true)}
        </dd>
      </div>
    );
  }

  return (
    <div className={`${styles.stat} ${styles.statLive}`}>
      <dt>
        {name} #{status.eventNumber}
      </dt>
      <dd className={styles.statValue}>{status.phaseName}</dd>
      <dd className={styles.statSub}>
        {NEXT_PHASE[status.phase] ?? 'Next phase'} in {formatLeft(left)}
        {left.days > 0 && left.hours > 0 && ` ${left.hours}h`} ({formatDate(deadline, true)})
      </dd>
    </div>
  );
}

/** Wins of a phase over all seasons, with the win rate (a bar fills to it) */
function RecordTile({ label, won, lost }: { label: string; won: number; lost: number }) {
  const played = won + lost;
  const rate = played > 0 ? Math.round((won / played) * 100) : null;
  return (
    <div className={styles.stat}>
      <dt>{label}</dt>
      <dd className={styles.statValue}>
        {won}
        <span className={styles.statUnit}> / {played}</span>
      </dd>
      <dd className={styles.rateRow}>
        <span className={styles.rateBar} aria-hidden="true">
          <span
            className={`${styles.rateFill} ${rate != null && rate >= 50 ? styles.rateGood : styles.rateBad}`}
            style={{ width: `${rate ?? 0}%` }}
          />
        </span>
        <span className={styles.rateValue}>{rate != null ? `${rate}% win rate` : 'No results yet'}</span>
      </dd>
      <dd className={styles.statSub}>
        {played > 0 ? `${plural(won, 'win')} · ${lost} ${lost === 1 ? 'loss' : 'losses'}` : '—'}
      </dd>
    </div>
  );
}

const CASTLE_TEXT: Record<NonNullable<KvkResult['castle']>, string> = {
  'we-captured': 'We captured their castle',
  'they-captured': 'They captured our castle',
  'we-defended': 'We defended our castle',
  'they-defended': 'They defended their castle',
};

function ResultPill({ label, won }: { label: string; won: boolean | null }) {
  return (
    <div className={styles.result}>
      <span className={styles.resultLabel}>{label}</span>
      <span className={`${styles.pill} ${won == null ? styles.pending : won ? styles.win : styles.lose}`}>
        {won == null ? 'Pending' : won ? 'Win' : 'Lose'}
      </span>
    </div>
  );
}

function MatchCard({
  match,
  season,
  result,
  kingdomId,
}: {
  match: KvkMatch;
  season?: KvkSeason;
  result: KvkResult;
  kingdomId: number;
}) {
  const date = season ? battleDay(season) : match.seasonDate ? new Date(match.seasonDate) : null;
  const outcome =
    result.opponent == null ? 'none' : result.battleWon == null ? 'pending' : result.battleWon ? 'won' : 'lost';
  return (
    <article className={`${styles.card} ${styles[`card_${outcome}`]}`}>
      <header className={styles.cardHeader}>
        <h4 className={styles.cardTitle}>{seasonTitle(season, match.seasonId)}</h4>
        {date && <span className={styles.cardDate}>{formatDate(date)}</span>}
      </header>

      {result.opponent == null ? (
        <p className={styles.noOpponent}>No opponent this season</p>
      ) : (
        <>
          <p className={styles.versus}>
            <span className={styles.ours}>#{kingdomId}</span>
            <span className={styles.vs}>vs</span>
            <Link href={`/${result.opponent}`} className={styles.opponent} title={`Open Kingdom ${result.opponent}`}>
              #{result.opponent}
            </Link>
          </p>
          <div className={styles.results}>
            <ResultPill label="Preparation" won={result.prepWon} />
            <ResultPill label="Battle" won={result.battleWon} />
          </div>
          {result.castle && <p className={styles.castle}>{CASTLE_TEXT[result.castle]}</p>}
        </>
      )}
    </article>
  );
}
