'use client';

import { useState } from 'react';
import Link from 'next/link';
import { LegionResultKey, Player } from '@/types';
import { SeasonMatchEntry, SeasonPlayerStats } from '@/utils/seasonStats';
import { getPlayerHref } from '@/utils/playerLinks';
import chartStyles from './PointsChart.module.css';
import styles from './SeasonStatsChart.module.css';

export interface SeasonChartLegion {
  key: LegionResultKey;
  title: string;
  /** e.g. "3 Wins · 1 Loss" */
  record: string | null;
  players: SeasonPlayerStats[];
}

interface SeasonStatsChartProps {
  legions: SeasonChartLegion[];
  /** Completed matches of the season */
  completedCount: number;
  /** player.id -> player (links, search by alias) */
  players: Map<string, Player>;
  /** Narrows the bars (name, current name or alias) */
  search?: string;
}

type Summary = { label: string; value: string; isName?: boolean };

interface StatTab {
  key: string;
  label: string;
  value: (s: SeasonPlayerStats) => number;
  format: (s: SeasonPlayerStats) => string;
  /** Extra text after the name, e.g. the MVP types */
  detail?: (s: SeasonPlayerStats) => string | null;
  /** The three numbers above the bars of a legion */
  summary: (list: SeasonPlayerStats[], completed: number) => Summary[];
  /** Negative values are possible (drawn in red) */
  signed?: boolean;
}

const formatNumber = (value: number) => value.toLocaleString('en-US');
const formatSigned = (value: number) =>
  value > 0 ? `+${formatNumber(value)}` : value < 0 ? `−${formatNumber(Math.abs(value))}` : '0';
const sum = (list: SeasonPlayerStats[], value: (s: SeasonPlayerStats) => number) =>
  list.reduce((total, s) => total + value(s), 0);
/** Name of the highest one (ties: most total points), or — when nobody has any */
const topName = (list: SeasonPlayerStats[], value: (s: SeasonPlayerStats) => number) => {
  const top = rank(list, value)[0];
  return top && value(top) > 0 ? top.name : '—';
};
const rank = (list: SeasonPlayerStats[], value: (s: SeasonPlayerStats) => number) =>
  [...list].sort((a, b) => value(b) - value(a) || b.totalScore - a.totalScore || a.name.localeCompare(b.name));

const TABS: StatTab[] = [
  {
    key: 'total',
    label: 'Total points',
    value: (s) => s.totalScore,
    format: (s) => formatNumber(s.totalScore),
    summary: (list) => [
      { label: 'Total', value: formatNumber(sum(list, (s) => s.totalScore)) },
      {
        label: 'Per player',
        value: formatNumber(list.length ? Math.round(sum(list, (s) => s.totalScore) / list.length) : 0),
      },
      { label: 'Top scorer', value: topName(list, (s) => s.totalScore), isName: true },
    ],
  },
  {
    key: 'average',
    label: 'Average points',
    value: (s) => s.averageScore,
    format: (s) => formatNumber(s.averageScore),
    detail: (s) => (s.showedUp > 0 ? `${s.showedUp} match${s.showedUp === 1 ? '' : 'es'}` : null),
    summary: (list) => {
      const showUps = sum(list, (s) => s.showedUp);
      return [
        { label: 'Per match', value: formatNumber(showUps ? Math.round(sum(list, (s) => s.totalScore) / showUps) : 0) },
        { label: 'Best average', value: formatNumber(Math.max(0, ...list.map((s) => s.averageScore))) },
        { label: 'Top', value: topName(list, (s) => s.averageScore), isName: true },
      ];
    },
  },
  {
    key: 'best',
    label: 'Best match',
    value: (s) => s.bestScore,
    format: (s) => formatNumber(s.bestScore),
    summary: (list) => [
      { label: 'Highest', value: formatNumber(Math.max(0, ...list.map((s) => s.bestScore))) },
      {
        label: 'Average best',
        value: formatNumber(list.length ? Math.round(sum(list, (s) => s.bestScore) / list.length) : 0),
      },
      { label: 'Top', value: topName(list, (s) => s.bestScore), isName: true },
    ],
  },
  {
    key: 'attendance',
    label: 'Showed up',
    value: (s) => s.showedUp,
    format: (s) => `${s.showedUp}`,
    detail: (s) => (s.substitutes > 0 ? `${s.substitutes}× sub` : null),
    summary: (list, completed) => {
      const possible = list.length * completed;
      return [
        { label: 'Show-ups', value: formatNumber(sum(list, (s) => s.showedUp)) },
        {
          label: 'Attendance',
          value: possible ? `${Math.round((sum(list, (s) => s.showedUp) / possible) * 100)}%` : '—',
        },
        { label: 'Every match', value: String(completed ? list.filter((s) => s.showedUp === completed).length : 0) },
      ];
    },
  },
  {
    key: 'mvps',
    label: 'MVPs',
    value: (s) => s.mvps,
    format: (s) => String(s.mvps),
    detail: (s) =>
      [...s.mvpCounts].map(([label, count]) => (count > 1 ? `${label} ×${count}` : label)).join(' · ') || null,
    summary: (list) => [
      { label: 'MVPs', value: String(sum(list, (s) => s.mvps)) },
      { label: 'Players', value: String(list.filter((s) => s.mvps > 0).length) },
      { label: 'Most MVPs', value: topName(list, (s) => s.mvps), isName: true },
    ],
  },
  {
    key: 'missed',
    label: 'No-shows',
    value: (s) => s.noShows + s.notAssigned,
    format: (s) => String(s.noShows + s.notAssigned),
    detail: (s) =>
      [s.noShows > 0 ? `${s.noShows} no-show` : null, s.notAssigned > 0 ? `${s.notAssigned} not assigned` : null]
        .filter(Boolean)
        .join(' · ') || null,
    summary: (list) => [
      { label: 'No-shows', value: String(sum(list, (s) => s.noShows)) },
      { label: 'Not assigned', value: String(sum(list, (s) => s.notAssigned)) },
      { label: 'Most missed', value: topName(list, (s) => s.noShows + s.notAssigned), isName: true },
    ],
  },
  {
    key: 'reliability',
    label: 'Reliability',
    value: (s) => s.reliability,
    format: (s) => formatSigned(s.reliability),
    signed: true,
    summary: (list) => [
      { label: 'Total', value: formatSigned(sum(list, (s) => s.reliability)) },
      {
        label: 'Per player',
        value: formatSigned(list.length ? Math.round(sum(list, (s) => s.reliability) / list.length) : 0),
      },
      { label: 'Most reliable', value: topName(list, (s) => s.reliability), isName: true },
    ],
  },
];

/** "M1: 12,300 · M2: sub 5,000 · M3: no-show · M4: not assigned" */
function describeMatches(matches: SeasonMatchEntry[]): string {
  return matches
    .map((m, index) => {
      const label = `M${index + 1}`;
      if (m.kind === 'pending') return null;
      if (m.kind === 'not-assigned') return `${label}: not assigned`;
      const mvp = m.mvps.length ? ` (${m.mvps.join(', ')})` : '';
      if (m.isSubstitute) return `${label}: sub ${m.score > 0 ? formatNumber(m.score) : 'not needed'}${mvp}`;
      return `${label}: ${m.score > 0 ? formatNumber(m.score) : 'no-show'}${mvp}`;
    })
    .filter(Boolean)
    .join(' · ');
}

/**
 * The season's players as ranked bars, one panel per legion (like the completed event's points overview),
 * with a tab per statistic. Both legions share one scale so their bars compare directly.
 */
export default function SeasonStatsChart({ legions, completedCount, players, search = '' }: SeasonStatsChartProps) {
  const [tabKey, setTabKey] = useState(TABS[0].key);
  const tab = TABS.find((t) => t.key === tabKey) ?? TABS[0];

  const query = search.trim().toLowerCase();
  const matchesSearch = (entry: SeasonPlayerStats) => {
    if (!query) return true;
    const player = players.get(entry.playerId);
    return [entry.name, player?.name, player?.aliasName].some((n) => n?.toLowerCase().includes(query));
  };

  const maxValue = Math.max(1, ...legions.flatMap((l) => l.players.map((s) => Math.abs(tab.value(s)))));

  return (
    <section className={chartStyles.section} aria-label="Season statistics">
      <div className={styles.tabs} role="tablist" aria-label="Statistic">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={t.key === tab.key}
            className={`${styles.tab} ${t.key === tab.key ? styles.tabActive : ''}`}
            onClick={() => setTabKey(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className={chartStyles.grid} role="tabpanel" aria-label={tab.label}>
        {legions.map((legion) => {
          const ranked = rank(legion.players, tab.value).map((entry, index) => ({ entry, rank: index + 1 }));
          const visible = ranked.filter(({ entry }) => matchesSearch(entry));

          return (
            <div key={legion.key} className={chartStyles.card}>
              <div className={chartStyles.cardHeader}>
                <h4 className={chartStyles.cardTitle}>
                  {legion.title}
                  <span className={styles.count}>
                    {legion.players.length} player{legion.players.length === 1 ? '' : 's'}
                  </span>
                </h4>
                {legion.record && <span className={chartStyles.result}>{legion.record}</span>}
              </div>

              <dl className={chartStyles.stats}>
                {tab.summary(legion.players, completedCount).map((stat) => (
                  <div key={stat.label} className={chartStyles.stat}>
                    <dt>{stat.label}</dt>
                    <dd className={stat.isName ? chartStyles.statName : undefined}>{stat.value}</dd>
                  </div>
                ))}
              </dl>

              {legion.players.length === 0 ? (
                <p className={chartStyles.empty}>No players registered in this legion.</p>
              ) : visible.length === 0 ? (
                <p className={chartStyles.empty}>No players match &quot;{search.trim()}&quot;.</p>
              ) : (
                <ol className={`${chartStyles.bars} ${tab.detail ? styles.withDetail : ''}`}>
                  {visible.map(({ entry, rank: position }) => {
                    const value = tab.value(entry);
                    const detail = tab.detail?.(entry) ?? null;
                    const didntPlay = entry.matches.every((m) => m.kind !== 'played');
                    const history = describeMatches(entry.matches);
                    const description = `${position}. ${entry.name}: ${tab.format(entry)} ${tab.label.toLowerCase()}${
                      detail ? ` (${detail})` : ''
                    }${history ? ` · ${history}` : ''}`;
                    const player = players.get(entry.playerId);

                    return (
                      <li
                        key={entry.playerId}
                        className={`${chartStyles.row} ${styles.row}`}
                        title={description}
                        aria-label={description}
                        tabIndex={0}
                      >
                        <span className={chartStyles.name}>
                          <span className={styles.rank}>{position}</span>
                          {tab.key !== 'mvps' && entry.mvps > 0 && (
                            <span className={chartStyles.mvp}>
                              <span aria-hidden="true">★</span>
                              {entry.mvps > 1 ? ` ${entry.mvps}` : ''}
                            </span>
                          )}
                          {player ? (
                            <Link href={getPlayerHref(player)} className={`${chartStyles.nameText} ${styles.link}`}>
                              {entry.name}
                            </Link>
                          ) : (
                            <span className={chartStyles.nameText}>{entry.name}</span>
                          )}
                          {didntPlay && <span className={chartStyles.sub}>Didn&apos;t play</span>}
                        </span>
                        <span className={chartStyles.track}>
                          <span
                            className={`${chartStyles.bar} ${tab.signed && value < 0 ? styles.negativeBar : ''}`}
                            style={{ width: `${(Math.abs(value) / maxValue) * 100}%` }}
                          />
                          <span className={chartStyles.value}>
                            {tab.format(entry)}
                            {detail && <span className={styles.detail}> ({detail})</span>}
                          </span>
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
