'use client';

import { Player } from '@/types';
import {
  EVENT_STATS,
  EventStatInput,
  EventStatKey,
  LegionStatsInput,
  formatStatValue,
  parseStatNumber,
} from '@/utils/eventStats';
import type { PointsLegion } from './EventPoints';
import styles from './EventStats.module.css';

const showedUp = (points: Record<string, string>, player: Player) => (Number(points[player.id]) || 0) > 0;

/** Locked completed event: how many showed up (points above 0) instead of every player's points */
export function Attendance({
  legion,
  points,
  mvp,
}: {
  legion: PointsLegion;
  points: Record<string, string>;
  /** Tri Alliance: the legion's MVP (player.id) */
  mvp: string | null;
}) {
  const players = legion.players.filter((p) => showedUp(points, p)).length;
  const substitutes = legion.substitutes.filter((p) => showedUp(points, p)).length;
  const noShows = legion.players.length - players + (legion.substitutes.length - substitutes);
  const mvpPlayer =
    mvp != null ? [...legion.players, ...legion.substitutes].find((p) => String(p.id) === String(mvp)) : null;

  if (legion.players.length + legion.substitutes.length === 0) {
    return <p className={styles.muted}>No players in this legion.</p>;
  }
  return (
    <dl className={styles.attendance}>
      <div className={`${styles.tile} ${styles.tileGood}`}>
        <dt>Showed up</dt>
        <dd>
          {players}
          <span className={styles.of}> / {legion.players.length}</span>
        </dd>
      </div>
      {/* Players and substitutes together */}
      <div className={`${styles.tile} ${noShows > 0 ? styles.tileBad : ''}`}>
        <dt>Didn&apos;t show up</dt>
        <dd>
          {noShows}
          {legion.substitutes.length > 0 && (
            <span className={styles.of}>
              {' '}
              ({legion.players.length - players} + {legion.substitutes.length - substitutes} subs)
            </span>
          )}
        </dd>
      </div>
      {legion.substitutes.length > 0 && (
        <div className={styles.tile}>
          <dt>Substitutes played</dt>
          <dd>
            {substitutes}
            <span className={styles.of}> / {legion.substitutes.length}</span>
          </dd>
        </div>
      )}
      {mvpPlayer && (
        <div className={styles.tile}>
          <dt>MVP</dt>
          <dd className={styles.mvpName}>{mvpPlayer.name}</dd>
        </div>
      )}
    </dl>
  );
}

/**
 * Player stats of a legion's battle: a total and its MVP per stat. Editable while the completed
 * event is unlocked; locked, the entered ones are shown as "Player stats".
 */
export default function EventStats({
  legion,
  stats,
  onChange,
  readOnly,
}: {
  legion: PointsLegion;
  stats: LegionStatsInput;
  onChange: (stat: EventStatKey, changes: Partial<EventStatInput>) => void;
  readOnly: boolean;
}) {
  const members = [...legion.players, ...legion.substitutes];
  const nameOf = (id: string | null) =>
    id != null ? members.find((p) => String(p.id) === String(id))?.name : undefined;

  if (readOnly) {
    const entered = EVENT_STATS.filter(({ key }) => stats[key].total.trim() || nameOf(stats[key].mvp));
    if (entered.length === 0) return null;
    return (
      <div className={styles.section}>
        <h4 className={styles.title}>Player stats</h4>
        <dl className={styles.list}>
          {entered.map(({ key, label }) => {
            const total = parseStatNumber(stats[key].total);
            const mvpName = nameOf(stats[key].mvp);
            const mvpValue = parseStatNumber(stats[key].mvpValue);
            return (
              <div key={key} className={styles.row}>
                <dt>{label}</dt>
                <dd className={styles.total}>{total !== null ? formatStatValue(key, total) : '—'}</dd>
                <dd className={styles.mvp}>
                  <span className={styles.mvpLabel}>MVP</span>{' '}
                  {mvpName ? (
                    <>
                      <span className={styles.mvpName}>{mvpName}</span>
                      {mvpValue !== null && `: ${formatStatValue(key, mvpValue)}`}
                    </>
                  ) : (
                    'None'
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
      </div>
    );
  }

  return (
    <div className={styles.section}>
      <h4 className={styles.title}>Player stats</h4>
      <p className={styles.hint}>
        From the battle report: the total, and the player with the most (MVP). E.g. 45.4M or 1233.
      </p>
      <div className={styles.editList}>
        {EVENT_STATS.map(({ key, label, compact }) => {
          const stat = stats[key];
          const id = `stat-${legion.key}-${key}`;
          const invalid = (raw: string) => raw.trim() !== '' && parseStatNumber(raw) === null;
          return (
            <div key={key} className={styles.editRow}>
              <label htmlFor={id} className={styles.editLabel}>
                {label}
              </label>
              <input
                id={id}
                type="text"
                inputMode={compact ? 'decimal' : 'numeric'}
                placeholder={compact ? 'e.g. 45.4M' : 'Total'}
                value={stat.total}
                onChange={(e) => onChange(key, { total: e.target.value })}
                className={`${styles.input} ${invalid(stat.total) ? styles.invalid : ''}`}
                aria-invalid={invalid(stat.total)}
              />
              <select
                value={stat.mvp ?? ''}
                onChange={(e) => onChange(key, { mvp: e.target.value || null })}
                className={styles.select}
                aria-label={`${label} MVP`}
              >
                <option value="">MVP: None</option>
                {members.map((player) => (
                  <option key={player.id} value={String(player.id)}>
                    {player.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                inputMode={compact ? 'decimal' : 'numeric'}
                placeholder={compact ? 'e.g. 2.9M' : "MVP's"}
                value={stat.mvpValue}
                onChange={(e) => onChange(key, { mvpValue: e.target.value })}
                disabled={!stat.mvp}
                className={`${styles.input} ${invalid(stat.mvpValue) ? styles.invalid : ''}`}
                aria-label={`${label}: the MVP's value`}
                aria-invalid={invalid(stat.mvpValue)}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
