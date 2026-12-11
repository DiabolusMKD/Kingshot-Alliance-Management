'use client';

import { use, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Alliance, AllianceEvent, EventPlayer, LegionResultKey, Player, SwordlandSeason } from '@/types';
import Navigation from '@/components/Navigation';
import Breadcrumbs from '@/components/Breadcrumbs';
import SeasonStatsChart from '@/components/SeasonStatsChart';
import { getAlliancesByKingdomId } from '@/utils/allianceService';
import { findAllianceBySlug } from '@/utils/allianceSlug';
import { formatAllianceLabel } from '@/utils/allianceLabel';
import { getAllianceEvents } from '@/utils/eventService';
import { getPlayersByIds } from '@/utils/playerService';
import { SEASON_MAX_MATCHES, formatSeasonTitle, getSeasonMatches } from '@/utils/seasonSchedule';
import { getEventPlayersOfEvents, getSeasonRosters, getSeasons } from '@/utils/seasonService';
import { summarizeSeason } from '@/utils/seasonStats';
import styles from './page.module.css';

const EVENT_ID = 1; // Swordland

const LEGIONS: { key: LegionResultKey; title: string; result: 'legion1Result' | 'legion2Result' }[] = [
  { key: 'legion_1', title: 'Legion 1', result: 'legion1Result' },
  { key: 'legion_2', title: 'Legion 2', result: 'legion2Result' },
];

interface PageProps {
  params: Promise<{ kingdomId: string; allianceSlug: string }>;
  searchParams: Promise<{ season?: string | string[] }>;
}

interface SeasonData {
  season: SwordlandSeason | null;
  /** All Swordland events of the alliance (for the season title) */
  events: AllianceEvent[];
  /** The season's matches, first to last */
  matches: AllianceEvent[];
  rows: EventPlayer[];
  roster: Map<string, LegionResultKey>;
  players: Map<string, Player>;
}

/** Statistics of one SSL season: every registered player of each legion, one chart per statistic */
export default function SeasonStatsPage({ params, searchParams }: PageProps) {
  const { kingdomId, allianceSlug } = use(params);
  const { season: seasonParam } = use(searchParams);
  const seasonId = Number(Array.isArray(seasonParam) ? seasonParam[0] : seasonParam);
  const kingdomIdNumber = Number(kingdomId);

  const [alliance, setAlliance] = useState<Alliance | null | undefined>(undefined);
  const [data, setData] = useState<SeasonData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    let isMounted = true;
    (async () => {
      try {
        const match = findAllianceBySlug(await getAlliancesByKingdomId(kingdomIdNumber), allianceSlug) ?? null;
        if (!isMounted) return;
        setAlliance(match);
        if (!match || !Number.isFinite(seasonId)) return;

        const [events, seasons] = await Promise.all([
          getAllianceEvents(match.id, EVENT_ID) as Promise<AllianceEvent[]>,
          getSeasons(match.id),
        ]);
        const matches = getSeasonMatches(events, seasonId);
        const completedIds = matches.filter((m) => m.status === 'completed').map((m) => m.id!);
        const [rows, rosters] = await Promise.all([
          getEventPlayersOfEvents(completedIds),
          getSeasonRosters([seasonId], events),
        ]);
        const roster = rosters.get(seasonId) ?? new Map<string, LegionResultKey>();
        // Only the season's registered players are counted
        const found = await getPlayersByIds([...roster.keys()]);
        if (!isMounted) return;
        setData({
          season: seasons.find((s) => s.id === seasonId) ?? null,
          events,
          matches,
          rows,
          roster,
          players: new Map(found.map((p) => [String(p.id), p])),
        });
        setError(null);
      } catch (err) {
        console.error('Failed to load the season statistics:', err);
        if (isMounted) setError(err instanceof Error ? err.message : 'Failed to load the season statistics');
      }
    })();
    return () => {
      isMounted = false;
    };
  }, [kingdomIdNumber, allianceSlug, seasonId]);

  const stats = useMemo(() => {
    if (!data) return [];
    const names = new Map([...data.players].map(([id, p]) => [id, p.name]));
    return summarizeSeason(data.matches, data.rows, data.roster, names);
  }, [data]);

  const swordlandHref = `/${kingdomId}/${allianceSlug}/events/swordland`;

  const renderShell = (content: React.ReactNode) => (
    <>
      <Navigation />
      <main className={styles.main}>
        <div className={styles.container}>
          <Breadcrumbs />
          {content}
        </div>
      </main>
    </>
  );

  if (alliance === null) return renderShell(<p className={styles.message}>Alliance not found.</p>);
  if (error) return renderShell(<p className={styles.message}>Couldn&apos;t load the statistics: {error}</p>);
  if (alliance && (!Number.isFinite(seasonId) || (data && !data.season && data.matches.length === 0)))
    return renderShell(<p className={styles.message}>Season not found.</p>);
  if (!alliance || !data) return renderShell(<p className={styles.message}>Loading the season statistics...</p>);

  const { matches } = data;
  const completed = matches.filter((m) => m.status === 'completed');
  const title = formatSeasonTitle(data.events, seasonId, data.season?.name ?? 'Season');
  const matchCount = Math.max(matches.length, SEASON_MAX_MATCHES);

  const legions = LEGIONS.map(({ key, title: legionTitle, result }) => {
    const wins = completed.filter((m) => m[result] === 'win').length;
    const losses = completed.filter((m) => m[result] === 'lose').length;
    return {
      key,
      title: legionTitle,
      record:
        wins + losses > 0 ? `${wins} Win${wins === 1 ? '' : 's'} · ${losses} Loss${losses === 1 ? '' : 'es'}` : null,
      players: stats.filter((s) => s.legion === key),
    };
  });

  return renderShell(
    <>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Season Statistics</h1>
          <p className={styles.subtitle}>
            {formatAllianceLabel(alliance)} · SSL {title}
            {data.season && title !== data.season.name ? ` (${data.season.name})` : ''} · {completed.length} of{' '}
            {matchCount} matches played
          </p>
        </div>
        <Link href={swordlandHref} className={styles.backButton}>
          ← Swordland events
        </Link>
      </header>

      <p className={styles.hint}>
        The players registered for the season, in the legion they registered in. Hover a player to see every match:
        points, substitute, no-show or not assigned, and MVPs (★).
      </p>

      <div className={styles.searchWrapper}>
        <input
          className={styles.searchInput}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search players..."
          aria-label="Search players"
        />
        <button
          type="button"
          className={styles.clearButton}
          onClick={() => setSearch('')}
          disabled={!search}
          aria-label="Clear search"
          title="Clear search"
        >
          ✕
        </button>
      </div>

      {stats.length === 0 ? (
        <p className={styles.message}>No players registered for this season yet.</p>
      ) : (
        <SeasonStatsChart legions={legions} completedCount={completed.length} players={data.players} search={search} />
      )}
    </>
  );
}
