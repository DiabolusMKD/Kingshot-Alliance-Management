'use client';

import { use, useCallback, useEffect, useMemo, useState } from 'react';
import Navigation from '@/components/Navigation';
import Breadcrumbs from '@/components/Breadcrumbs';
import Dialog from '@/components/Dialog';
import TransferPlayerForm, { TransferPlayerFormResult } from '@/components/TransferPlayerForm';
import {
  NameCell,
  PlayerPhoto,
  PowerCell,
  YesNoSelect,
  StatusBadge,
  TransferDetails,
  capInputValue,
  currentAlliance,
} from '@/components/TransferCells';
import { useCanLead } from '@/components/EditMode';
import { useToast } from '@/components/Toast';
import { Alliance } from '@/types';
import { getAlliancesByKingdomId } from '@/utils/allianceService';
import { findAllianceBySlug } from '@/utils/allianceSlug';
import { formatAllianceLabel } from '@/utils/allianceLabel';
import { formatNumbers } from '@/utils/formatNumbers';
import {
  AllianceTransfersData,
  MAX_SPECIAL_PASSES,
  PASS_SHORT_LABELS,
  STATUS_LABELS,
  TRANSFER_CHECKS,
  TRANSFER_PASSES,
  TransferCandidate,
  TransferDetailsFields,
  TransferPass,
  addTransferCandidate,
  capState,
  deleteTransferCandidate,
  getAllianceTransfers,
  parseCap,
  setInternalCap,
  submitTransfers,
  updateTransferCandidate,
} from '@/utils/transfers';
import tableStyles from '@/components/PlayersTable.module.css';
import styles from '@/components/Transfers.module.css';

const PASS_SELECT_CLASS: Record<TransferPass, string> = {
  ordinary: '',
  special: styles.selectSpecial,
  ffa: styles.selectFfa,
};

interface TransfersPageProps {
  params: Promise<{ kingdomId: string; allianceSlug: string }>;
}

/**
 * The alliance's transfer list (leadership: Leader link, or god): players of other kingdoms it
 * wants. Picked players (Add to transfer) are submitted to the Transfer Manager (the King).
 */
export default function AllianceTransfersPage({ params }: TransfersPageProps) {
  const { kingdomId, allianceSlug } = use(params);
  const kingdomIdNumber = Number(kingdomId);
  const toast = useToast();
  const [alliance, setAlliance] = useState<Alliance | null | undefined>(undefined);
  const canLead = useCanLead(alliance?.id);

  const [data, setData] = useState<AllianceTransfersData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [editing, setEditing] = useState<TransferCandidate | null>(null);
  const [viewing, setViewing] = useState<TransferCandidate | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [capText, setCapText] = useState('');
  const [isSavingCap, setIsSavingCap] = useState(false);

  useEffect(() => {
    let isMounted = true;
    getAlliancesByKingdomId(kingdomIdNumber)
      .then((alliances) => isMounted && setAlliance(findAllianceBySlug(alliances, allianceSlug) || null))
      .catch(() => isMounted && setAlliance(null));
    return () => {
      isMounted = false;
    };
  }, [kingdomIdNumber, allianceSlug]);

  const load = useCallback(async () => {
    if (!alliance) return;
    try {
      const result = await getAllianceTransfers(alliance.id);
      setData(result);
      setCapText(capInputValue(result.internalCap));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load the transfer list');
    }
  }, [alliance]);

  // Again once the Leader link is recognised (the first try may come before it)
  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load, canLead]);

  const replace = (candidate: TransferCandidate) =>
    setData((d) => d && { ...d, candidates: d.candidates.map((c) => (c.id === candidate.id ? candidate : c)) });

  /** The cap the list is coloured by: leadership's own, else the Transfer Manager's */
  const cap = data ? (data.internalCap ?? data.kingdomCap) : null;

  const candidates = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (data?.candidates ?? []).filter(
      (c) =>
        !term ||
        c.name.toLowerCase().includes(term) ||
        c.playerId.includes(term) ||
        (c.currentAllianceTag ?? '').toLowerCase().includes(term) ||
        String(c.currentKingdomId ?? '').includes(term)
    );
  }, [data, search]);

  const picked = (data?.candidates ?? []).filter((c) => c.status === 'draft' && c.selected);
  const specialOnList = (data?.candidates ?? []).filter((c) => c.passType === 'special' && c.status !== 'draft');

  const change = async (candidate: TransferCandidate, changes: Parameters<typeof updateTransferCandidate>[2]) => {
    if (!alliance) return;
    setBusyId(candidate.id);
    try {
      replace(await updateTransferCandidate(alliance.id, candidate.id, changes));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (candidate: TransferCandidate) => {
    if (!alliance) return;
    if (!window.confirm(`Remove ${candidate.name} from the transfer list?`)) return;
    setBusyId(candidate.id);
    try {
      await deleteTransferCandidate(alliance.id, candidate.id);
      setData((d) => d && { ...d, candidates: d.candidates.filter((c) => c.id !== candidate.id) });
      toast.success(`${candidate.name} removed from the list`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to remove');
    } finally {
      setBusyId(null);
    }
  };

  const add = async (result: TransferPlayerFormResult) => {
    if (!alliance || !result.player) return;
    const candidate = await addTransferCandidate(alliance.id, result.player, {
      mysticTrialScore: result.mysticTrialScore,
      passType: result.passType,
      ...result.details,
    });
    setData((d) => d && { ...d, candidates: [candidate, ...d.candidates] });
    setIsAdding(false);
    toast.success(`${candidate.name} added to the list`);
  };

  const saveEdit = async (result: TransferPlayerFormResult) => {
    if (!alliance || !editing) return;
    const updated = await updateTransferCandidate(alliance.id, editing.id, {
      mysticTrialScore: result.mysticTrialScore,
      passType: result.passType,
      ...changedDetails(editing, result.details),
      ...(result.player ? { player: result.player } : {}),
    });
    replace(updated);
    setEditing(null);
    toast.success(`${updated.name} saved`);
  };

  const submit = async () => {
    if (!alliance || picked.length === 0) return;
    const over = picked.filter((c) => capState(c, data?.kingdomCap ?? null) === 'over');
    const warning =
      over.length > 0
        ? `\n\n${over.length} of them ${over.length === 1 ? 'is' : 'are'} over the Transfer Cap without a Special Transfer Pass.`
        : '';
    if (!window.confirm(`Submit ${picked.length} player(s) to the Transfer Manager?${warning}`)) return;
    setIsSubmitting(true);
    try {
      const { submitted } = await submitTransfers(alliance.id);
      toast.success(`${submitted} player(s) submitted to the Transfer Manager`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to submit');
    } finally {
      setIsSubmitting(false);
    }
  };

  const saveCap = async () => {
    if (!alliance) return;
    const internalCap = parseCap(capText.trim());
    if (internalCap === undefined) {
      toast.error('The Transfer Cap must be a positive number');
      return;
    }
    setIsSavingCap(true);
    try {
      await setInternalCap(alliance.id, internalCap);
      setData((d) => d && { ...d, internalCap });
      toast.success(
        internalCap != null
          ? `Internal Transfer Cap set to ${formatNumbers(internalCap)}`
          : 'Internal Transfer Cap removed'
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save the cap');
    } finally {
      setIsSavingCap(false);
    }
  };

  const shell = (content: React.ReactNode) => (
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

  if (!alliance) {
    return shell(<p className={styles.muted}>{alliance === undefined ? 'Loading…' : 'Alliance not found.'}</p>);
  }
  if (error && !data) {
    return shell(
      <>
        <h1 className={styles.title}>Transfers</h1>
        <p className={styles.error}>{error}</p>
      </>
    );
  }
  if (!data) return shell(<p className={styles.muted}>Loading the transfer list…</p>);

  return shell(
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>Transfers · {formatAllianceLabel(alliance)}</h1>
          <p className={styles.subtitle}>
            Players of other kingdoms the alliance wants. Pick them with <em>Add to transfer</em> and submit them to the
            Transfer Manager (King of Kingdom {kingdomId}). Only the alliance&apos;s leadership sees this page.
          </p>
        </div>
        <div className={styles.headerActions}>
          <button type="button" className={styles.secondaryButton} onClick={() => setIsAdding(true)}>
            + Add player
          </button>
          <button
            type="button"
            className={styles.primaryButton}
            onClick={submit}
            disabled={picked.length === 0 || isSubmitting}
            title={picked.length === 0 ? 'Pick players with "Add to transfer" first' : undefined}
          >
            {isSubmitting ? 'Submitting…' : `Submit to Transfer Manager (${picked.length})`}
          </button>
        </div>
      </div>

      <div className={styles.summary}>
        <div className={styles.summaryTile}>
          <span className={styles.summaryLabel}>Transfer</span>
          <span className={styles.summaryValue}>{data.transferNumber != null ? `#${data.transferNumber}` : '—'}</span>
          <span className={styles.summarySub}>Running or next (kingshot.net)</span>
        </div>
        <div className={styles.summaryTile}>
          <span className={styles.summaryLabel}>Kingdom Transfer Cap</span>
          <span className={styles.summaryValue}>
            {data.kingdomCap != null ? formatNumbers(data.kingdomCap) : 'Not set'}
          </span>
          <span className={styles.summarySub}>Set by the Transfer Manager</span>
        </div>
        <div className={styles.summaryTile}>
          <label htmlFor="internalCap" className={styles.summaryLabel}>
            Internal Transfer Cap
          </label>
          <div className={styles.capRow}>
            <input
              id="internalCap"
              type="number"
              min="0"
              className={styles.capInput}
              value={capText}
              onChange={(e) => setCapText(e.target.value)}
              placeholder="None"
            />
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={saveCap}
              disabled={isSavingCap || capText === capInputValue(data.internalCap)}
            >
              {isSavingCap ? 'Saving…' : 'Save'}
            </button>
          </div>
          <span className={styles.summarySub}>Only for this list&apos;s colours</span>
        </div>
        <div className={styles.summaryTile}>
          <span className={styles.summaryLabel}>Special Transfer Passes</span>
          <span className={styles.summaryValue}>
            {data.specialApproved}/{MAX_SPECIAL_PASSES}
          </span>
          <span className={styles.summarySub}>Approved in the kingdom · {specialOnList.length} submitted by you</span>
        </div>
      </div>

      <p className={styles.legend}>
        Power vs {data.internalCap != null ? 'the internal' : "the kingdom's"} cap:{' '}
        <span className={styles.cap_within}>within</span> ·{' '}
        <span className={styles.cap_special}>over, Special Transfer Pass</span> ·{' '}
        <span className={styles.cap_ffa}>FFA (no cap, transfers on their own: tracking only)</span> ·{' '}
        <span className={styles.cap_over}>over, ordinary (can&apos;t transfer)</span>
      </p>

      <div className={tableStyles.container}>
        <div className={tableStyles.searchWrapper}>
          <input
            type="text"
            placeholder="Search by name, ID, alliance or kingdom..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={tableStyles.searchInput}
          />
          <button className={tableStyles.clearButton} onClick={() => setSearch('')} title="Clear search">
            ✕
          </button>
          <span className={tableStyles.playerCount}>{data.candidates.length} players</span>
        </div>
        <div className={tableStyles.tableWrapper}>
          <table className={`${tableStyles.table} ${styles.compactTable}`}>
            <thead>
              <tr>
                <th>No.</th>
                <th>Photo</th>
                <th>Name</th>
                <th>Power</th>
                <th>Mystic Trial</th>
                <th>From</th>
                <th>Pass</th>
                <th title="Transfer Passes needed">Passes</th>
                {TRANSFER_CHECKS.map((check) => (
                  <th key={check.key} title={check.label}>
                    {check.short}
                  </th>
                ))}
                <th>Transfer</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {candidates.map((c, index) => {
                const state = capState(c, cap);
                const busy = busyId === c.id;
                return (
                  <tr key={c.id} className={state === 'over' ? styles.rowOver : undefined}>
                    <td>{index + 1}</td>
                    <td>
                      <PlayerPhoto candidate={c} />
                    </td>
                    <td>
                      <NameCell candidate={c} onOpen={() => setViewing(c)} />
                    </td>
                    <td>
                      <PowerCell power={c.power} state={state} />
                    </td>
                    <td>{c.mysticTrialScore != null ? c.mysticTrialScore.toLocaleString('en-US') : '—'}</td>
                    <td className={styles.fromCell}>
                      K{c.currentKingdomId ?? '?'}
                      <span>{currentAlliance(c)}</span>
                    </td>
                    <td>
                      <select
                        className={`${styles.select} ${PASS_SELECT_CLASS[c.passType] ?? ''}`}
                        value={c.passType}
                        disabled={busy}
                        onChange={(e) => change(c, { passType: e.target.value as TransferPass })}
                        aria-label={`Transfer pass of ${c.name}`}
                        title={
                          c.status !== 'draft' ? 'Changing it sends the player back to the Transfer Manager' : undefined
                        }
                      >
                        {TRANSFER_PASSES.map((pass) => (
                          <option key={pass} value={pass}>
                            {PASS_SHORT_LABELS[pass]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <PassesInput
                        candidate={c}
                        disabled={busy}
                        onSave={(passesNeeded) => change(c, { passesNeeded })}
                      />
                    </td>
                    {TRANSFER_CHECKS.map((check) => (
                      <td key={check.key}>
                        <YesNoSelect
                          value={c[check.key]}
                          label={`${check.label}: ${c.name}`}
                          disabled={busy}
                          onChange={(value) => change(c, { [check.key]: value })}
                        />
                      </td>
                    ))}
                    <td>
                      {c.status === 'draft' ? (
                        <select
                          className={`${styles.select} ${c.selected ? styles.selectPicked : ''}`}
                          value={c.selected ? 'add' : 'none'}
                          disabled={busy}
                          onChange={(e) => change(c, { selected: e.target.value === 'add' })}
                          aria-label={`Transfer of ${c.name}`}
                        >
                          <option value="none">Not added</option>
                          <option value="add">Add to transfer</option>
                        </select>
                      ) : (
                        <div className={styles.statusCell}>
                          <StatusBadge status={c.status} passType={c.passType} short />
                          <button
                            type="button"
                            className={styles.withdrawButton}
                            disabled={busy}
                            onClick={() =>
                              window.confirm(`Withdraw ${c.name}? They go back to the list, not submitted.`) &&
                              change(c, { withdraw: true })
                            }
                            title={`${STATUS_LABELS[c.status]}${c.transferNumber != null ? ` (transfer #${c.transferNumber})` : ''}: withdraw back to the list`}
                          >
                            Withdraw
                          </button>
                        </div>
                      )}
                    </td>
                    <td>
                      <div className={tableStyles.actions}>
                        <button
                          type="button"
                          className={tableStyles.viewButton}
                          onClick={() => setViewing(c)}
                          title="View player"
                          aria-label={`View ${c.name}`}
                        >
                          <svg
                            width="14"
                            height="14"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7Z" />
                            <circle cx="12" cy="12" r="3" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          className={tableStyles.editButton}
                          onClick={() => setEditing(c)}
                          title="Edit player"
                          disabled={busy}
                        >
                          ✎
                        </button>
                        <button
                          type="button"
                          className={tableStyles.deleteButton}
                          onClick={() => remove(c)}
                          title="Remove from the list"
                          aria-label={`Remove ${c.name}`}
                          disabled={busy}
                        >
                          🗑
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {candidates.length === 0 && (
            <div className={tableStyles.empty}>
              <p>
                {data.candidates.length > 0
                  ? 'No players match your search.'
                  : 'No players yet. Add players of other kingdoms with "+ Add player".'}
              </p>
            </div>
          )}
        </div>
      </div>

      <Dialog isOpen={isAdding} onClose={() => setIsAdding(false)} title="Add player to the transfer list">
        {isAdding && (
          <TransferPlayerForm kingdomId={kingdomIdNumber} onSubmit={add} onCancel={() => setIsAdding(false)} />
        )}
      </Dialog>

      <Dialog isOpen={editing != null} onClose={() => setEditing(null)} title={editing ? `Edit ${editing.name}` : ''}>
        {editing && (
          <TransferPlayerForm
            key={editing.id}
            candidate={editing}
            kingdomId={kingdomIdNumber}
            onSubmit={saveEdit}
            onCancel={() => setEditing(null)}
          />
        )}
      </Dialog>

      <Dialog isOpen={viewing != null} onClose={() => setViewing(null)} title={viewing?.name ?? ''}>
        {viewing && (
          <TransferDetails
            candidate={viewing}
            cap={cap}
            capLabel={data.internalCap != null ? 'Internal Transfer Cap' : 'Kingdom Transfer Cap'}
          />
        )}
      </Dialog>
    </>
  );
}

/** Only the passes / checks the edit form changed (so a save never resets the others) */
function changedDetails(candidate: TransferCandidate, details: TransferDetailsFields): TransferDetailsFields {
  return Object.fromEntries(
    Object.entries(details).filter(([key, value]) => candidate[key as keyof TransferDetailsFields] !== value)
  );
}

/** Transfer Passes needed, saved when the field loses focus (or on Enter) */
function PassesInput({
  candidate,
  disabled,
  onSave,
}: {
  candidate: TransferCandidate;
  disabled: boolean;
  onSave: (passesNeeded: number | null) => void;
}) {
  const saved = candidate.passesNeeded != null ? String(candidate.passesNeeded) : '';
  const [text, setText] = useState(saved);
  const [shown, setShown] = useState(saved);
  // A new value from the server replaces what's typed
  if (saved !== shown) {
    setShown(saved);
    setText(saved);
  }
  const save = () => {
    const value = text.trim() === '' ? null : Number(text);
    if (value != null && !(Number.isInteger(value) && value >= 0)) {
      setText(saved);
      return;
    }
    if (value !== candidate.passesNeeded) onSave(value);
  };
  return (
    <input
      type="number"
      min="0"
      step="1"
      className={styles.passesInput}
      value={text}
      disabled={disabled}
      placeholder="—"
      onChange={(e) => setText(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      aria-label={`Transfer Passes needed: ${candidate.name}`}
      title="Transfer Passes needed"
    />
  );
}
