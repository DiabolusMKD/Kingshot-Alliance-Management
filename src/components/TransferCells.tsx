'use client';

import { formatNumbers } from '@/utils/formatNumbers';
import {
  CAP_STATE_TEXT,
  CapState,
  FFA_STATUS_LABEL,
  FFA_STATUS_TEXT,
  PASS_LABELS,
  STATUS_LABELS,
  STATUS_SHORT_LABELS,
  TRANSFER_CHECKS,
  TransferCandidate,
  TransferPass,
  TransferStatus,
} from '@/utils/transfers';
import styles from './Transfers.module.css';

/** Power, coloured against the cap (green within, violet with a Special Pass, red over) */
export function PowerCell({ power, state }: { power: number | null; state: CapState }) {
  return (
    <span className={`${styles.power} ${styles[`cap_${state}`]}`} title={CAP_STATE_TEXT[state] || undefined}>
      {power != null ? formatNumbers(power) : '—'}
    </span>
  );
}

/**
 * `short` in the tables (the full label on hover). A submitted FFA player isn't decided by the
 * Transfer Manager: shown as tracking only.
 */
export function StatusBadge({
  status,
  passType,
  short = false,
}: {
  status: TransferStatus;
  passType?: TransferPass;
  short?: boolean;
}) {
  if (passType === 'ffa' && status !== 'draft') {
    return (
      <span className={`${styles.status} ${styles.status_ffa}`} title={FFA_STATUS_TEXT}>
        {short ? 'Tracking' : FFA_STATUS_LABEL}
      </span>
    );
  }
  return (
    <span
      className={`${styles.status} ${styles[`status_${status}`]}`}
      title={short ? STATUS_LABELS[status] : undefined}
    >
      {short ? STATUS_SHORT_LABELS[status] : STATUS_LABELS[status]}
    </span>
  );
}

/** Name (opens the details) with the in-game id under it */
export function NameCell({ candidate, onOpen }: { candidate: TransferCandidate; onOpen: () => void }) {
  return (
    <div className={styles.nameCell}>
      <button type="button" className={styles.nameButton} onClick={onOpen}>
        {candidate.name}
      </button>
      <span>ID {candidate.playerId}</span>
    </div>
  );
}

export function PlayerPhoto({ candidate }: { candidate: TransferCandidate }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={candidate.profilePhoto || '/images/default-profile.png'} alt="" className={styles.photo} loading="lazy" />
  );
}

const yesNoClass = (value: boolean | null) =>
  value == null ? styles.yesNo_unset : value ? styles.yesNo_yes : styles.yesNo_no;

/** Yes (green) / No (red) / — (not filled in) */
export function YesNo({ value }: { value: boolean | null }) {
  return <span className={`${styles.yesNo} ${yesNoClass(value)}`}>{value == null ? '—' : value ? 'Yes' : 'No'}</span>;
}

/** Yes / No / — picker, coloured like YesNo */
export function YesNoSelect({
  value,
  onChange,
  label,
  disabled,
}: {
  value: boolean | null;
  onChange: (value: boolean | null) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <select
      className={`${styles.yesNoSelect} ${yesNoClass(value)}`}
      value={value == null ? '' : value ? 'yes' : 'no'}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value === '' ? null : e.target.value === 'yes')}
      aria-label={label}
      title={label}
    >
      <option value="">—</option>
      <option value="yes">Yes</option>
      <option value="no">No</option>
    </select>
  );
}

export const currentAlliance = (c: TransferCandidate) =>
  c.currentAllianceTag ? `[${c.currentAllianceTag}]${c.currentAllianceName ?? ''}` : '—';

/** A typed cap: '' = none */
export const capInputValue = (cap: number | null) => (cap != null ? String(cap) : '');

/** Details of a player of the list (View) */
export function TransferDetails({
  candidate,
  cap,
  capLabel,
}: {
  candidate: TransferCandidate;
  cap: number | null;
  capLabel: string;
}) {
  const rows: [string, React.ReactNode][] = [
    ['Player ID', candidate.playerId],
    ['Power', candidate.power != null ? formatNumbers(candidate.power) : '—'],
    [
      'Mystic Trial score',
      candidate.mysticTrialScore != null ? candidate.mysticTrialScore.toLocaleString('en-US') : '—',
    ],
    ['Current kingdom', candidate.currentKingdomId ?? '—'],
    ['Current alliance', currentAlliance(candidate)],
    ['Transfer pass', PASS_LABELS[candidate.passType] ?? candidate.passType],
    ['Transfer Passes needed', candidate.passesNeeded ?? '—'],
    ...TRANSFER_CHECKS.map((check): [string, React.ReactNode] => [
      check.label,
      <YesNo key={check.key} value={candidate[check.key]} />,
    ]),
    ['Status', <StatusBadge key="status" status={candidate.status} passType={candidate.passType} />],
    ['Transfer', candidate.transferNumber != null ? `#${candidate.transferNumber}` : '—'],
    [capLabel, cap != null ? formatNumbers(cap) : 'Not set'],
  ];
  if (candidate.submittedAt) rows.push(['Submitted', new Date(candidate.submittedAt).toLocaleString('en-GB')]);
  if (candidate.decidedAt) rows.push(['Decided', new Date(candidate.decidedAt).toLocaleString('en-GB')]);

  return (
    <div className={styles.details}>
      <div className={styles.detailsHeader}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={candidate.profilePhoto || '/images/default-profile.png'} alt="" className={styles.detailsPhoto} />
        <div>
          <strong>{candidate.name}</strong>
          {candidate.level != null && <span> · TC {candidate.level}</span>}
        </div>
      </div>
      <dl className={styles.detailsList}>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
