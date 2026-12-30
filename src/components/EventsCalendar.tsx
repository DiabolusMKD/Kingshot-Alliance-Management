'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Dialog from './Dialog';
import {
  CalendarEvent,
  DAY_MS,
  EVENT_CATEGORIES,
  EventCategory,
  KingdomEvents,
  TimeMode,
  WEEK_MS,
  categoryLabel,
  categoryOf,
  eventEnd,
  eventIcon,
  eventStart,
  eventState,
  fetchKingdomEvents,
  formatDay,
  formatDuration,
  formatEventRange,
  weekStartOf,
} from '@/utils/kingshotEvents';
import styles from './EventsCalendar.module.css';

/** How many weeks back the calendar goes (the API has the four weeks of the current cycle) */
const MAX_WEEKS_BACK = 3;
const TIME_MODE_KEY = 'kam-events-time-mode';

const CATEGORY_CLASS: Record<EventCategory, string> = {
  WAR: styles.catWar,
  ALLIANCE: styles.catAlliance,
  GROWTH: styles.catGrowth,
  SPECIAL: styles.catSpecial,
  DEALS: styles.catDeals,
  PACK: styles.catPack,
};

const eventKey = (e: CalendarEvent) => `${e.event}-${e.startUtc}-${e.phase}`;

interface EventsCalendarProps {
  kingdomId: number;
  /** The alliance's base path (/903/alliance-x): Swordland / Tri-Alliance events link to its pages */
  allianceBase?: string;
}

/** One week of the kingdom's events (kingshot.net), grouped by category; an event opens its details */
export default function EventsCalendar({ kingdomId, allianceBase }: EventsCalendarProps) {
  // 0 = this week, -1 = last week … (weeks of the current four-week cycle)
  const [offset, setOffset] = useState(0);
  const [currentWeek, setCurrentWeek] = useState<number | null>(null);
  const [data, setData] = useState<KingdomEvents | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [timeMode, setTimeMode] = useState<TimeMode>('utc');
  const [hidden, setHidden] = useState<Set<EventCategory>>(new Set());
  const [collapsed, setCollapsed] = useState<Set<EventCategory>>(new Set(['PACK']));
  const [showEnded, setShowEnded] = useState(false);
  const [selected, setSelected] = useState<CalendarEvent | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const saved = localStorage.getItem(TIME_MODE_KEY);
    // Deferred: no state set while the effect runs
    const timer = setTimeout(() => {
      if (saved === 'local' || saved === 'utc') setTimeMode(saved);
    }, 0);
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      clearTimeout(timer);
      clearInterval(tick);
    };
  }, []);

  const changeTimeMode = (mode: TimeMode) => {
    setTimeMode(mode);
    localStorage.setItem(TIME_MODE_KEY, mode);
  };

  const load = useCallback(
    async (week: number | undefined, isCurrent: () => boolean) => {
      setIsLoading(true);
      try {
        const result = await fetchKingdomEvents(kingdomId, week);
        if (!isCurrent()) return;
        setData(result);
        setCurrentWeek(result.calendar.currentWeek);
        setError(null);
      } catch (err) {
        if (isCurrent()) setError(err instanceof Error ? err.message : 'Failed to load the events');
      } finally {
        if (isCurrent()) setIsLoading(false);
      }
    },
    [kingdomId]
  );

  // The week to ask for: this week by default, else counted back from the current one
  const requestedWeek = offset === 0 || currentWeek == null ? undefined : ((currentWeek - 1 + offset + 4) % 4) + 1;

  useEffect(() => {
    let isMounted = true;
    const timer = setTimeout(() => load(requestedWeek, () => isMounted), 0);
    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [load, requestedWeek]);

  const weekStart = data ? weekStartOf(data) : null;
  const weekEnd = weekStart != null ? weekStart + WEEK_MS : null;
  const isThisWeek = weekStart != null && now >= weekStart && now < weekStart + WEEK_MS;

  // The week's events (those overlapping it), soonest first
  const events = useMemo(() => {
    if (!data || weekStart == null || weekEnd == null) return [];
    return data.calendar.events
      .filter((e) => eventStart(e) < weekEnd && eventEnd(e) > weekStart)
      .sort((a, b) => eventStart(a) - eventStart(b) || eventEnd(a) - eventEnd(b) || a.title.localeCompare(b.title));
  }, [data, weekStart, weekEnd]);

  const endedCount = isThisWeek ? events.filter((e) => eventEnd(e) <= now).length : 0;
  const visible = events.filter((e) => !hidden.has(categoryOf(e)) && (showEnded || !isThisWeek || eventEnd(e) > now));

  const groups = EVENT_CATEGORIES.map((category) => ({
    ...category,
    events: visible.filter((e) => categoryOf(e) === category.key),
  })).filter((g) => g.events.length > 0);

  const toggle = <T,>(set: Set<T>, value: T) => {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    return next;
  };

  const days = weekStart != null ? Array.from({ length: 7 }, (_, i) => weekStart + i * DAY_MS) : [];
  const nowPercent = isThisWeek && weekStart != null ? ((now - weekStart) / WEEK_MS) * 100 : null;

  return (
    <section className={styles.calendar} aria-labelledby="eventsCalendarTitle">
      <header className={styles.header}>
        <div>
          <h2 id="eventsCalendarTitle" className={styles.title}>
            Event Calendar
          </h2>
          <p className={styles.range}>
            {weekStart != null
              ? `${formatDay(weekStart, 'utc', true)} – ${formatDay(weekStart + 6 * DAY_MS, 'utc', true)}`
              : 'Loading…'}
            {isLoading && data && <span className={styles.loadingDot}> · Loading…</span>}
          </p>
        </div>
        <div className={styles.nav}>
          <button
            type="button"
            className={styles.navButton}
            onClick={() => setOffset((o) => o - 1)}
            disabled={offset <= -MAX_WEEKS_BACK || currentWeek == null || isLoading}
            aria-label="Previous week"
            title="Previous week"
          >
            ←
          </button>
          <button
            type="button"
            className={`${styles.navButton} ${offset === 0 ? styles.navActive : ''}`}
            onClick={() => setOffset(0)}
            disabled={offset === 0 || isLoading}
          >
            This week
          </button>
          <button
            type="button"
            className={styles.navButton}
            onClick={() => setOffset((o) => o + 1)}
            disabled={offset >= 0 || isLoading}
            aria-label="Next week"
            title={offset >= 0 ? "Next week's events aren't out yet" : 'Next week'}
          >
            →
          </button>
        </div>
      </header>

      <div className={styles.controls}>
        <div className={styles.segmented} role="group" aria-label="Show times in">
          <button
            type="button"
            className={timeMode === 'utc' ? styles.segmentActive : ''}
            onClick={() => changeTimeMode('utc')}
            aria-pressed={timeMode === 'utc'}
          >
            Game time (UTC)
          </button>
          <button
            type="button"
            className={timeMode === 'local' ? styles.segmentActive : ''}
            onClick={() => changeTimeMode('local')}
            aria-pressed={timeMode === 'local'}
          >
            My time
          </button>
        </div>
        <div className={styles.chips} role="group" aria-label="Categories">
          {EVENT_CATEGORIES.map((c) => (
            <button
              key={c.key}
              type="button"
              className={`${styles.chip} ${CATEGORY_CLASS[c.key]} ${hidden.has(c.key) ? styles.chipOff : ''}`}
              onClick={() => setHidden((h) => toggle(h, c.key))}
              aria-pressed={!hidden.has(c.key)}
            >
              <span className={styles.dot} aria-hidden="true" />
              {c.label}
            </button>
          ))}
        </div>
        {endedCount > 0 && (
          <button type="button" className={styles.endedToggle} onClick={() => setShowEnded((s) => !s)}>
            {showEnded ? 'Hide ended' : `Show ended (${endedCount})`}
          </button>
        )}
      </div>

      {error && !data ? (
        <p className={styles.error}>Couldn&apos;t load the events: {error}</p>
      ) : !data ? (
        <p className={styles.muted}>Loading the events…</p>
      ) : (
        <>
          {error && <p className={styles.error}>Couldn&apos;t load that week: {error}</p>}
          <div className={styles.grid}>
            <div className={`${styles.row} ${styles.daysRow}`}>
              <div className={styles.info} />
              <div className={styles.days}>
                {days.map((day) => {
                  const isToday = isThisWeek && now >= day && now < day + DAY_MS;
                  const [weekday, date] = [
                    new Date(day).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' }),
                    new Date(day).getUTCDate(),
                  ];
                  return (
                    <div key={day} className={`${styles.day} ${isToday ? styles.today : ''}`}>
                      <span className={styles.weekday}>{weekday}</span>
                      <span className={styles.date}>{date}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {groups.length === 0 && <p className={styles.muted}>No events to show for this week.</p>}

            {groups.map((group) => {
              const isCollapsed = collapsed.has(group.key);
              return (
                <div key={group.key} className={styles.group}>
                  <button
                    type="button"
                    className={`${styles.groupHeader} ${CATEGORY_CLASS[group.key]}`}
                    onClick={() => setCollapsed((c) => toggle(c, group.key))}
                    aria-expanded={!isCollapsed}
                  >
                    <span className={styles.dot} aria-hidden="true" />
                    <span className={styles.groupTitle}>{group.label}</span>
                    <span className={styles.groupCount}>{group.events.length}</span>
                    <span className={`${styles.chevron} ${isCollapsed ? styles.chevronClosed : ''}`} aria-hidden="true">
                      ▾
                    </span>
                  </button>
                  {!isCollapsed &&
                    group.events.map((event) => (
                      <EventRow
                        key={eventKey(event)}
                        event={event}
                        weekStart={weekStart!}
                        now={now}
                        nowPercent={nowPercent}
                        timeMode={timeMode}
                        onOpen={() => setSelected(event)}
                      />
                    ))}
                </div>
              );
            })}
          </div>
          <p className={styles.footnote}>
            Days are game days (UTC). Data from{' '}
            <a href={`https://kingshot.net/calendar?kingdom=${kingdomId}`} target="_blank" rel="noreferrer">
              kingshot.net
            </a>
            ; opponents, alliance entry and limited-time events are decided in the game.
          </p>
        </>
      )}

      <Dialog
        isOpen={selected != null}
        onClose={() => setSelected(null)}
        title={
          selected ? (
            <span className={styles.dialogTitle}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={eventIcon(selected)} alt="" className={styles.dialogIcon} />
              {selected.title}
            </span>
          ) : (
            ''
          )
        }
      >
        {selected && (
          <EventDetails
            event={selected}
            others={events.filter((e) => e.event === selected.event && eventKey(e) !== eventKey(selected))}
            now={now}
            timeMode={timeMode}
            allianceBase={allianceBase}
            onOpen={setSelected}
          />
        )}
      </Dialog>
    </section>
  );
}

function EventRow({
  event,
  weekStart,
  now,
  nowPercent,
  timeMode,
  onOpen,
}: {
  event: CalendarEvent;
  weekStart: number;
  now: number;
  nowPercent: number | null;
  timeMode: TimeMode;
  onOpen: () => void;
}) {
  const start = eventStart(event);
  const end = eventEnd(event);
  const from = Math.max(0, (start - weekStart) / WEEK_MS);
  const to = Math.min(1, (end - weekStart) / WEEK_MS);
  const state = eventState(event, now);
  const category = categoryOf(event);
  const battle = event.phase === 'battle';

  return (
    <button
      type="button"
      className={`${styles.row} ${styles.eventRow} ${CATEGORY_CLASS[category]} ${state.kind === 'ended' ? styles.ended : ''}`}
      onClick={onOpen}
    >
      <div className={`${styles.info} ${battle ? styles.infoBattle : ''}`}>
        <span className={styles.infoTitle}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={eventIcon(event)} alt="" className={styles.icon} loading="lazy" />
          <span>
            {event.title}
            {battle && ' battle'}
          </span>
        </span>
        <span className={styles.infoRange}>{formatEventRange(event, timeMode)}</span>
        <span className={`${styles.state} ${styles[`state_${state.kind}`]}`}>
          {state.text}
          {event.confidence === 'probable' && <span className={styles.estimated}> · Estimated</span>}
        </span>
      </div>
      <div className={styles.track}>
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} className={styles.cell} />
        ))}
        <span
          className={`${styles.bar} ${start < weekStart ? styles.contLeft : ''} ${end > weekStart + WEEK_MS ? styles.contRight : ''} ${battle ? styles.barBattle : ''}`}
          style={{ left: `${from * 100}%`, width: `${(to - from) * 100}%` }}
          title={`${event.title}: ${formatEventRange(event, timeMode)}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={eventIcon(event)} alt="" className={styles.barIcon} loading="lazy" />
          {/* Under about a day the title doesn't fit: the icon alone (the title is on the left) */}
          {to - from >= 0.12 && <span className={styles.barLabel}>{event.title}</span>}
        </span>
        {nowPercent != null && <span className={styles.nowLine} style={{ left: `${nowPercent}%` }} />}
      </div>
    </button>
  );
}

/** The event pages of the app, for the events it has its own pages for */
const APP_PAGES: Record<string, { path: string; label: string }> = {
  'swordland-showdown': { path: 'events/swordland', label: 'Open Swordland' },
  'tri-alliance-clash': { path: 'events/tri-alliance', label: 'Open Tri Alliance' },
};

function EventDetails({
  event,
  others,
  now,
  timeMode,
  allianceBase,
  onOpen,
}: {
  event: CalendarEvent;
  others: CalendarEvent[];
  now: number;
  timeMode: TimeMode;
  allianceBase?: string;
  onOpen: (event: CalendarEvent) => void;
}) {
  const start = eventStart(event);
  const end = eventEnd(event);
  const state = eventState(event, now);
  const category = categoryOf(event);
  const appPage = allianceBase ? APP_PAGES[event.event] : undefined;
  const dateOnly = event.precision === 'day';
  const when = (time: number) =>
    dateOnly
      ? formatDay(time, timeMode, true)
      : `${formatDay(time, timeMode, true)}, ${new Date(time).toLocaleTimeString('en-GB', {
          hour: '2-digit',
          minute: '2-digit',
          timeZone: timeMode === 'utc' ? 'UTC' : undefined,
        })}`;

  return (
    <div className={styles.details}>
      <div className={styles.badges}>
        <span className={`${styles.badge} ${CATEGORY_CLASS[category]}`}>
          <span className={styles.dot} aria-hidden="true" />
          {categoryLabel(event)}
        </span>
        {event.isMainEvent && <span className={styles.badge}>Main event</span>}
        {event.phase === 'battle' && <span className={`${styles.badge} ${styles.badgeBattle}`}>Battle</span>}
        {event.confidence === 'probable' && <span className={styles.badge}>Estimated</span>}
      </div>

      <dl className={styles.facts}>
        <div>
          <dt>Starts</dt>
          <dd>{when(start)}</dd>
        </div>
        <div>
          <dt>Ends</dt>
          <dd>{when(dateOnly ? end - DAY_MS : end)}</dd>
        </div>
        <div>
          <dt>Duration</dt>
          <dd>{formatDuration(end - start)}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd className={styles[`state_${state.kind}`]}>{state.text}</dd>
        </div>
      </dl>

      <p className={styles.timeNote}>
        Times in {timeMode === 'utc' ? 'game time (UTC)' : 'your time'}
        {dateOnly && ' · only the dates are known'}.
      </p>

      {event.confidence === 'probable' && (
        <p className={styles.note}>
          The date follows the usual rotation but has not been confirmed for every kingdom yet.
        </p>
      )}

      {others.length > 0 && (
        <div className={styles.others}>
          <h3>Also this week</h3>
          <ul>
            {others.map((other) => (
              <li key={eventKey(other)}>
                <button type="button" onClick={() => onOpen(other)}>
                  {other.title}
                  {other.phase === 'battle' && ' battle'}: {formatEventRange(other, timeMode)}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {appPage && (
        <Link href={`${allianceBase}/${appPage.path}`} className={styles.appLink}>
          {appPage.label} →
        </Link>
      )}
    </div>
  );
}
