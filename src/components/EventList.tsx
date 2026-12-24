'use client';

import { Fragment, useEffect, useState } from 'react';
import Link from 'next/link';
import { AllianceEvent, EventStatus, SwordlandSeason } from '@/types';
import { LegionSchedule, formatEventDateTimeUtc, getLegionSchedules } from '@/utils/legionSchedule';
import { OpponentSummary, formatOpponentLabel, getOpponentsByEvent } from '@/utils/opponentService';
import { SEASON_MAX_MATCHES, formatSeasonTitle, getSeasonMatches } from '@/utils/seasonSchedule';
import { useCanEdit } from './EditMode';
import { hasNotes } from '@/utils/notes';
import styles from './EventList.module.css';

const RESULT_LABELS: Record<string, string> = {
  win: 'Win',
  lose: 'Lose',
  '1st': '1st place',
  '2nd': '2nd place',
  '3rd': '3rd place',
};

// Badge colour per result: Swordland win/lose, Tri Alliance podium places
const RESULT_STYLES: Record<string, string> = {
  win: styles.resultWin,
  lose: styles.resultLose,
  '1st': styles.resultFirst,
  '2nd': styles.resultSecond,
  '3rd': styles.resultThird,
};

interface EventListProps {
  events: AllianceEvent[];
  /** Swordland: SSL seasons, shown on the SSL badge */
  seasons?: SwordlandSeason[];
  onEventClick: (event: AllianceEvent) => void;
  onDeleteEvent: (id: number) => Promise<void>;
  isLoading?: boolean;
  /** Swordland: link to an SSL season's statistics page (shown above its matches) */
  getSeasonStatsHref?: (seasonId: number) => string;
}

export default function EventList({
  events,
  seasons = [],
  onEventClick,
  onDeleteEvent,
  isLoading = false,
  getSeasonStatsHref,
}: EventListProps) {
  const canEdit = useCanEdit();
  // Opponents of every listed event (one request; reloaded when the list changes)
  const [opponents, setOpponents] = useState<Map<number, OpponentSummary[]>>(new Map());
  // SSL seasons expanded in Past Events
  const [openSeasons, setOpenSeasons] = useState<Set<number>>(new Set());
  const eventIdsKey = events.map((e) => e.id).join(',');
  useEffect(() => {
    let isMounted = true;
    getOpponentsByEvent(events.map((e) => e.id!)).then((map) => isMounted && setOpponents(map));
    return () => {
      isMounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventIdsKey]);

  const getStatusColor = (status: EventStatus) => {
    switch (status) {
      case 'not-started':
        return styles.statusNotStarted;
      case 'ongoing':
        return styles.statusOngoing;
      case 'completed':
        return styles.statusCompleted;
      default:
        return '';
    }
  };

  const formatDate = (dateString?: string) => formatEventDateTimeUtc(dateString) ?? 'No date set';

  // Separate upcoming and past events
  const now = new Date();
  const upcomingEvents = events.filter((event) => {
    if (!event.startsAt) return false;
    return new Date(event.startsAt) > now;
  });

  const pastEvents = events.filter((event) => {
    if (!event.startsAt) return true; // No date events go to past
    return new Date(event.startsAt) <= now;
  });

  if (isLoading) {
    return <div className={styles.loading}>Loading events...</div>;
  }

  if (events.length === 0) {
    return <div className={styles.empty}>No events created yet. Create your first event!</div>;
  }

  /** "Sunday, 14:00 UTC" - only when a start time was picked */
  const formatSchedule = (schedule: LegionSchedule) =>
    schedule.time ? [schedule.weekday, `${schedule.time} UTC`].filter(Boolean).join(', ') : null;

  // Each legion's result (columns on the event) with its start time
  const renderResults = (event: AllianceEvent) => {
    const schedules = getLegionSchedules(event);
    const legions = [
      { title: 'Legion 1', status: event.legion1Result, schedule: formatSchedule(schedules.legion_1) },
      { title: 'Legion 2', status: event.legion2Result, schedule: formatSchedule(schedules.legion_2) },
    ].filter((legion): legion is typeof legion & { status: string } => !!legion.status);
    if (legions.length === 0) return null;

    return (
      <div className={styles.field}>
        <label>Results:</label>
        <ul className={styles.resultList}>
          {legions.map(({ title, status, schedule }) => (
            <li key={title} className={styles.resultRow}>
              <span className={styles.resultLegion}>
                {title}
                {schedule && <span className={styles.resultSchedule}>{schedule}</span>}
              </span>
              <span className={`${styles.resultBadge} ${RESULT_STYLES[status] ?? ''}`}>
                {RESULT_LABELS[status] ?? status}
              </span>
            </li>
          ))}
        </ul>
      </div>
    );
  };

  // Opponents per legion: "Legion 1  vs [fKn]Name #1079"
  const renderOpponents = (event: AllianceEvent) => {
    const list = opponents.get(event.id!) ?? [];
    if (list.length === 0) return null;
    const legions = (['legion_1', 'legion_2'] as const)
      .map((key, index) => ({ title: `Legion ${index + 1}`, list: list.filter((o) => o.legion === key) }))
      .filter((legion) => legion.list.length > 0);

    return (
      <div className={styles.field}>
        <label>Opponents:</label>
        <ul className={styles.resultList}>
          {legions.map(({ title, list: legionOpponents }) => (
            <li key={title} className={styles.opponentRow}>
              <span className={styles.opponentLegion}>{title}</span>
              <span className={styles.opponentNames}>
                {legionOpponents.map((o) => (
                  <span key={`${o.kingdomId}-${o.allianceTag}`} className={styles.opponentChip}>
                    {formatOpponentLabel(o)}
                    <span className={styles.opponentServer}>#{o.kingdomId}</span>
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </div>
    );
  };

  const playerCount = (event: AllianceEvent) => event.event_player?.[0]?.count ?? 0;

  type CardOptions = {
    allowDelete: boolean;
    /** SSL badge text after "SSL · " (default: the season's name) */ sslLabel?: string;
  };

  const renderEventCard = (event: AllianceEvent, { allowDelete, sslLabel }: CardOptions) => (
    <div key={event.id} className={styles.eventCard}>
      {/* The whole card opens the event (a full-card button under the content) */}
      <button
        type="button"
        className={styles.cardOpen}
        onClick={() => onEventClick(event)}
        aria-label={`Open event of ${formatDate(event.startsAt)}`}
      />
      <div className={styles.cardHeader}>
        <div className={styles.dateInfo}>
          <span className={styles.date}>{formatDate(event.startsAt)}</span>
          <span className={`${styles.status} ${getStatusColor(event.status)}`}>{event.status}</span>
          {event.eventVariant === 'sls' && (
            <span className={styles.variantBadge} title="Swordland Summit League">
              SSL
              {sslLabel
                ? ` · ${sslLabel}`
                : seasons.find((s) => s.id === event.seasonId)
                  ? ` · ${seasons.find((s) => s.id === event.seasonId)!.name}`
                  : ''}
            </span>
          )}
        </div>
        {/* Completed events keep their results and player history: they can't be deleted */}
        {allowDelete && canEdit && event.status !== 'completed' && (
          <button onClick={() => onDeleteEvent(event.id!)} className={styles.deleteBtn} title="Delete event">
            ✕
          </button>
        )}
      </div>

      <div className={styles.cardBody}>
        {event.rules && (
          <div className={styles.field}>
            <label>Rules:</label>
            <p>{event.rules}</p>
          </div>
        )}

        {renderOpponents(event)}

        {renderResults(event)}

        {hasNotes(event.notes) && (
          <div className={styles.field}>
            <label>Notes:</label>
            <p className={styles.notesHint}>📝 Notes available, open the event to read them</p>
          </div>
        )}

        <div className={styles.field}>
          <label>Assignments:</label>
          <p>
            {playerCount(event) > 0
              ? `${playerCount(event)} player${playerCount(event) === 1 ? '' : 's'}`
              : 'Not configured'}
          </p>
        </div>
      </div>
    </div>
  );

  const renderEventCards = (eventList: AllianceEvent[], options: CardOptions) => (
    <div className={styles.eventsGrid}>{eventList.map((event) => renderEventCard(event, options))}</div>
  );

  // ---------------- Past events: one card per SSL season ----------------
  type PastItem =
    { kind: 'event'; event: AllianceEvent } | { kind: 'season'; seasonId: number; matches: AllianceEvent[] };
  const pastItems: PastItem[] = [];
  const seasonItems = new Map<number, Extract<PastItem, { kind: 'season' }>>();
  for (const event of pastEvents) {
    if (event.eventVariant === 'sls' && event.seasonId != null) {
      let item = seasonItems.get(event.seasonId);
      if (!item) {
        // The season sits where its latest past match would be
        item = { kind: 'season', seasonId: event.seasonId, matches: [] };
        seasonItems.set(event.seasonId, item);
        pastItems.push(item);
      }
      item.matches.push(event);
    } else {
      pastItems.push({ kind: 'event', event });
    }
  }

  const toggleSeason = (seasonId: number) =>
    setOpenSeasons((prev) => {
      const next = new Set(prev);
      if (next.has(seasonId)) next.delete(seasonId);
      else next.add(seasonId);
      return next;
    });

  const renderSeason = ({ seasonId, matches }: Extract<PastItem, { kind: 'season' }>) => {
    const isOpen = openSeasons.has(seasonId);
    const season = seasons.find((s) => s.id === seasonId);
    const title = formatSeasonTitle(events, seasonId, season?.name);
    // Match number in the season (all its matches, upcoming too), shown on each match's badge
    const allMatches = getSeasonMatches(events, seasonId);
    const matchNumber = (event: AllianceEvent) => allMatches.findIndex((e) => e.id === event.id) + 1;
    const pastMatches = [...matches].sort((a, b) => matchNumber(b) - matchNumber(a));
    // Wins / losses of each legion over the season's past matches
    const legionRecords = [
      { title: 'Legion 1', results: matches.map((e) => e.legion1Result) },
      { title: 'Legion 2', results: matches.map((e) => e.legion2Result) },
    ]
      .map(({ title, results }) => ({
        title,
        wins: results.filter((r) => r === 'win').length,
        losses: results.filter((r) => r === 'lose').length,
      }))
      .filter((record) => record.wins + record.losses > 0);
    const panelId = `season-${seasonId}-matches`;

    return (
      <Fragment key={`season-${seasonId}`}>
        <div className={`${styles.eventCard} ${isOpen ? styles.seasonCardOpen : ''}`}>
          <button
            type="button"
            className={styles.cardOpen}
            onClick={() => toggleSeason(seasonId)}
            aria-expanded={isOpen}
            aria-controls={panelId}
            aria-label={`${isOpen ? 'Hide' : 'Show'} the matches of ${title}`}
          />
          <div className={styles.cardHeader}>
            <div className={styles.dateInfo}>
              <span className={styles.date}>{title}</span>
              <span className={styles.variantBadge} title="Swordland Summit League">
                SSL
              </span>
            </div>
            <span className={`${styles.chevron} ${isOpen ? styles.chevronOpen : ''}`} aria-hidden="true">
              ▾
            </span>
          </div>
          <div className={styles.cardBody}>
            <div className={styles.field}>
              <label>Matches:</label>
              <p>
                {matches.length} of {Math.max(allMatches.length, SEASON_MAX_MATCHES)} played
              </p>
            </div>
            {legionRecords.length > 0 && (
              <div className={styles.field}>
                <label>Results:</label>
                <ul className={styles.resultList}>
                  {legionRecords.map(({ title, wins, losses }) => (
                    <li key={title} className={styles.resultRow}>
                      <span className={styles.resultLegion}>{title}</span>
                      <span className={styles.seasonRecord}>
                        <span className={`${styles.resultBadge} ${styles.resultWin}`}>
                          {wins} Win{wins === 1 ? '' : 's'}
                        </span>
                        <span className={`${styles.resultBadge} ${styles.resultLose}`}>
                          {losses} Loss{losses === 1 ? '' : 'es'}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className={styles.seasonHint}>{isOpen ? 'Hide matches' : 'Show matches'}</p>
          </div>
        </div>

        {/* The season's past matches, expanded below its card (full row) */}
        <div id={panelId} className={`${styles.seasonPanel} ${isOpen ? styles.seasonPanelOpen : ''}`} inert={!isOpen}>
          <div className={styles.seasonPanelInner}>
            <div className={styles.seasonMatches}>
              {getSeasonStatsHref && (
                <div className={styles.seasonActions}>
                  <Link href={getSeasonStatsHref(seasonId)} className={styles.seasonStatsLink}>
                    📊 Season Statistics
                  </Link>
                  <span className={styles.seasonActionsHint}>
                    Every registered player per legion: points per match, show-ups, MVPs
                  </span>
                </div>
              )}
              <div className={styles.eventsGrid}>
                {pastMatches.map((event) =>
                  renderEventCard(event, { allowDelete: true, sslLabel: `Match ${matchNumber(event)}` })
                )}
              </div>
            </div>
          </div>
        </div>
      </Fragment>
    );
  };

  return (
    <div className={styles.container}>
      {upcomingEvents.length > 0 && (
        <div className={styles.section}>
          <h2 className={styles.title}>Upcoming Events</h2>
          {/* Upcoming events can't be deleted for now */}
          {renderEventCards(upcomingEvents, { allowDelete: false })}
        </div>
      )}

      {pastEvents.length > 0 && (
        <div className={styles.section}>
          <h2 className={styles.title}>Past Events</h2>
          <div className={styles.eventsGrid}>
            {pastItems.map((item) =>
              item.kind === 'season' ? renderSeason(item) : renderEventCard(item.event, { allowDelete: true })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
