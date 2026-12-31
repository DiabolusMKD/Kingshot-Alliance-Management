/**
 * kingshot.net's events API (https://kingshot.net/docs#tag/events): the running or next KvK and
 * transfer, and one week of a kingdom's event calendar. Fetched through our route
 * /api/kingdoms/[kingdomId]/events (cached there for a minute).
 */

/** The running or next KvK / transfer */
export interface EventStatus {
  /** KvK: preparation, battle or countdown. Transfer: pre-transfer, invitational, open or countdown */
  phase: string;
  phaseName: string;
  timeLeft: { days: number; hours: number; minutes: number; seconds: number; total: number };
  /** The KvK or transfer number of the running or next one */
  eventNumber: number;
  accent: string;
  icon: string;
}

export type EventCategory = 'WAR' | 'ALLIANCE' | 'GROWTH' | 'DEALS' | 'SPECIAL' | 'PACK';

export interface CalendarEvent {
  titleKey: string;
  title: string;
  type: EventCategory | string;
  startDay: string;
  endDay: string;
  isMainEvent: boolean;
  startUtc: string;
  /** Inclusive (…T23:59:59.999Z) */
  endUtc: string;
  isActive: boolean;
  /** Event id, also the icon's name (public/icons/events/<event>.webp) */
  event: string;
  phase: 'event' | 'battle';
  /** `day`: only the dates are known */
  precision: 'time' | 'day';
  /** `probable`: the usual rotation, not confirmed for every kingdom yet */
  confidence: 'confirmed' | 'probable';
}

export interface KingdomEvents {
  timestamp: string;
  kvk: EventStatus;
  transfer: EventStatus;
  calendar: {
    kingdom: number;
    cycleReference: string;
    /** Week of the four-week cycle (1–4) */
    currentWeek: number;
    currentDay: string;
    requestedWeek: number;
    events: CalendarEvent[];
  };
}

/** A kingdom's events; `week` is a week of the current four-week cycle (1–4), default this week */
export async function fetchKingdomEvents(kingdomId: number, week?: number): Promise<KingdomEvents> {
  const query = week ? `?week=${week}` : '';
  const response = await fetch(`/api/kingdoms/${kingdomId}/events${query}`, { cache: 'no-store' });
  const body = await response.json().catch(() => null);
  if (!response.ok || body?.status !== 'success') throw new Error(body?.error ?? `HTTP ${response.status}`);
  return body.data as KingdomEvents;
}

// ---------------- CALENDAR ----------------

export const DAY_MS = 24 * 60 * 60 * 1000;
export const WEEK_MS = 7 * DAY_MS;

/** Calendar groups, in the order they're shown */
export const EVENT_CATEGORIES: { key: EventCategory; label: string }[] = [
  { key: 'WAR', label: 'Battle' },
  { key: 'ALLIANCE', label: 'Alliance' },
  { key: 'GROWTH', label: 'Growth' },
  { key: 'SPECIAL', label: 'Special' },
  { key: 'DEALS', label: 'Deals' },
  { key: 'PACK', label: 'Packs' },
];

export const categoryOf = (event: CalendarEvent): EventCategory =>
  EVENT_CATEGORIES.some((c) => c.key === event.type) ? (event.type as EventCategory) : 'SPECIAL';

export const categoryLabel = (event: CalendarEvent) =>
  EVENT_CATEGORIES.find((c) => c.key === categoryOf(event))?.label ?? 'Special';

export const eventIcon = (event: Pick<CalendarEvent, 'event'>) => `/icons/events/${event.event}.webp`;

export const eventStart = (event: CalendarEvent) => new Date(event.startUtc).getTime();
/** Exclusive end (the API's end is inclusive, to the millisecond) */
export const eventEnd = (event: CalendarEvent) => new Date(event.endUtc).getTime() + 1;

/** Monday 00:00 UTC of the week `time` is in */
export function mondayUtc(time: number) {
  const date = new Date(time);
  const day = (date.getUTCDay() + 6) % 7; // Monday = 0
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - day * DAY_MS;
}

/**
 * Monday 00:00 UTC of the response's requested week. Weeks are those of the current four-week
 * cycle, so a later week number than the current one is from the cycle before (earlier dates).
 */
export function weekStartOf(data: KingdomEvents) {
  const { currentWeek, requestedWeek } = data.calendar;
  let offset = requestedWeek - currentWeek;
  if (offset > 0) offset -= 4;
  return mondayUtc(new Date(data.timestamp).getTime()) + offset * WEEK_MS;
}

/** "4d 6h" / "6h 50m" / "12m" */
export function formatDuration(ms: number) {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const days = Math.floor(minutes / (24 * 60));
  const hours = Math.floor((minutes % (24 * 60)) / 60);
  const mins = minutes % 60;
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return `${Math.max(1, mins)}m`;
}

export type EventState = { kind: 'upcoming' | 'active' | 'ended'; text: string };

export function eventState(event: CalendarEvent, now: number): EventState {
  const start = eventStart(event);
  const end = eventEnd(event);
  if (now < start) return { kind: 'upcoming', text: `Starts in ${formatDuration(start - now)}` };
  if (now < end) return { kind: 'active', text: `Ends in ${formatDuration(end - now)}` };
  return { kind: 'ended', text: 'Ended' };
}

/** Times in game time (UTC) or the browser's own time zone */
export type TimeMode = 'utc' | 'local';

const tz = (mode: TimeMode) => (mode === 'utc' ? 'UTC' : undefined);

export const formatDay = (time: number, mode: TimeMode, withYear = false) =>
  new Date(time).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(withYear ? { year: 'numeric' } : {}),
    timeZone: tz(mode),
  });

export const formatClock = (time: number, mode: TimeMode) =>
  new Date(time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz(mode) });

/** "Mon 28 Dec, 00:00 – Sun 3 Jan, 24:00" style range; date-only events show the dates */
export function formatEventRange(event: CalendarEvent, mode: TimeMode) {
  const start = eventStart(event);
  const end = eventEnd(event);
  if (event.precision === 'day') {
    const last = end - DAY_MS;
    return last <= start ? formatDay(start, mode) : `${formatDay(start, mode)} – ${formatDay(last, mode)}`;
  }
  const sameDay = formatDay(start, mode) === formatDay(end - 1, mode);
  return sameDay
    ? `${formatDay(start, mode)} · ${formatClock(start, mode)}–${formatClock(end, mode)}`
    : `${formatDay(start, mode)}, ${formatClock(start, mode)} – ${formatDay(end, mode)}, ${formatClock(end, mode)}`;
}

// ---------------- KVK / TRANSFER ----------------

/** When the status's current phase ends (the next one starts) */
export const statusDeadline = (status: EventStatus, timestamp: string) =>
  new Date(timestamp).getTime() + status.timeLeft.total;
