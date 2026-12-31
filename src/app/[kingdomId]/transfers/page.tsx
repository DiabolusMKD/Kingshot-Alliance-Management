'use client';

import { use, useCallback, useEffect, useState } from 'react';
import Navigation from '@/components/Navigation';
import Breadcrumbs from '@/components/Breadcrumbs';
import Dialog from '@/components/Dialog';
import {
  NameCell,
  PlayerPhoto,
  PowerCell,
  StatusBadge,
  TransferDetails,
  YesNo,
  capInputValue,
  currentAlliance,
} from '@/components/TransferCells';
import { useCanRule } from '@/components/EditMode';
import { useToast } from '@/components/Toast';
import { formatNumbers } from '@/utils/formatNumbers';
import {
  KingdomTransfersData,
  FFA_STATUS_TEXT,
  MAX_SPECIAL_PASSES,
  PASS_SHORT_LABELS,
  TRANSFER_CHECKS,
  TRANSFER_PASSES,
  TransferPass,
  capState,
  decideTransfer,
  getKingdomTransfers,
  parseCap,
  setTransferCap,
} from '@/utils/transfers';
import tableStyles from '@/components/PlayersTable.module.css';
import styles from '@/components/Transfers.module.css';

const PASS_SELECT_CLASS: Record<TransferPass, string> = {
  ordinary: '',
  special: styles.selectSpecial,
  ffa: styles.selectFfa,
};

interface KingdomTransfersPageProps {
  params: Promise<{ kingdomId: string }>;
}

type Candidate = KingdomTransfersData['candidates'][number];

/**
 * Transfer Manager (the kingdom's King, or god): the players each alliance submitted for a
 * transfer. Approve or reject them, set the Transfer Cap, at most two Special Transfer Passes.
 */
export default function KingdomTransfersPage({ params }: KingdomTransfersPageProps) {
  const { kingdomId } = use(params);
  const kingdomIdNumber = Number(kingdomId);
  const canRule = useCanRule(kingdomIdNumber);
  const toast = useToast();

  const [transfer, setTransfer] = useState<number | undefined>(undefined);
  const [data, setData] = useState<KingdomTransfersData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [viewing, setViewing] = useState<Candidate | null>(null);
  const [capText, setCapText] = useState('');
  const [isSavingCap, setIsSavingCap] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await getKingdomTransfers(kingdomIdNumber, transfer);
      setData(result);
      setCapText(capInputValue(result.transferCap));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load the transfers');
    }
  }, [kingdomIdNumber, transfer]);

  // Again once the King link is recognised (the first try may come before it)
  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load, canRule]);

  const decide = async (
    candidate: Candidate,
    changes: { status?: 'approved' | 'rejected' | 'submitted'; passType?: TransferPass }
  ) => {
    setBusyId(candidate.id);
    try {
      const updated = await decideTransfer(kingdomIdNumber, candidate.id, changes);
      setData((d) => {
        if (!d) return d;
        const candidates = d.candidates.map((c) => (c.id === updated.id ? { ...c, ...updated } : c));
        const specialApproved = candidates.filter((c) => c.status === 'approved' && c.passType === 'special').length;
        return { ...d, candidates, specialApproved };
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setBusyId(null);
    }
  };

  const saveCap = async () => {
    const transferCap = parseCap(capText.trim());
    if (transferCap === undefined) {
      toast.error('The Transfer Cap must be a positive number');
      return;
    }
    setIsSavingCap(true);
    try {
      await setTransferCap(kingdomIdNumber, transferCap);
      setData((d) => d && { ...d, transferCap });
      toast.success(transferCap != null ? `Transfer Cap set to ${formatNumbers(transferCap)}` : 'Transfer Cap removed');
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

  if (error && !data) {
    return shell(
      <>
        <h1 className={styles.title}>Transfers · Kingdom {kingdomId}</h1>
        <p className={styles.error}>{error}</p>
      </>
    );
  }
  if (!data) return shell(<p className={styles.muted}>Loading the transfers…</p>);

  const cap = data.transferCap;
  // By the alliance sending them, the alliance with the most players first
  const byAlliance = new Map<number, Candidate[]>();
  data.candidates.forEach((c) => byAlliance.set(c.allianceId, [...(byAlliance.get(c.allianceId) ?? []), c]));
  const groups = [...byAlliance.values()].sort((a, b) => b.length - a.length);
  // FFA players aren't decided: counted apart
  const decided = data.candidates.filter((c) => c.passType !== 'ffa');
  const count = (status: Candidate['status']) => decided.filter((c) => c.status === status).length;
  const ffaCount = data.candidates.length - decided.length;
  const specialsFull = data.specialApproved >= MAX_SPECIAL_PASSES;

  return shell(
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>Transfers · Kingdom {kingdomId}</h1>
          <p className={styles.subtitle}>
            The players each alliance wants to bring in. Approve or reject them; ordinary transfers must be within the
            Transfer Cap, and at most {MAX_SPECIAL_PASSES} Special Transfer Passes can be approved per transfer.
          </p>
        </div>
        {data.transferNumbers.length > 0 && (
          <div className={styles.headerActions}>
            <label htmlFor="transferNumber" className={styles.summaryLabel}>
              Transfer
            </label>
            <select
              id="transferNumber"
              className={styles.select}
              value={data.transferNumber ?? ''}
              onChange={(e) => setTransfer(Number(e.target.value))}
            >
              {data.transferNumbers.map((n) => (
                <option key={n} value={n}>
                  #{n}
                  {n === data.currentTransferNumber ? ' (current)' : ''}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className={styles.summary}>
        <div className={styles.summaryTile}>
          <label htmlFor="transferCap" className={styles.summaryLabel}>
            Transfer Cap
          </label>
          <div className={styles.capRow}>
            <input
              id="transferCap"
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
              disabled={isSavingCap || capText === capInputValue(data.transferCap)}
            >
              {isSavingCap ? 'Saving…' : 'Save'}
            </button>
          </div>
          <span className={styles.summarySub}>Maximum power for ordinary transfers</span>
        </div>
        <div className={`${styles.summaryTile} ${specialsFull ? styles.summaryFull : ''}`}>
          <span className={styles.summaryLabel}>Special Transfer Passes</span>
          <span className={styles.summaryValue}>
            {data.specialApproved}/{MAX_SPECIAL_PASSES}
          </span>
          <span className={styles.summarySub}>Approved for this transfer</span>
        </div>
        <div className={styles.summaryTile}>
          <span className={styles.summaryLabel}>Waiting</span>
          <span className={styles.summaryValue}>{count('submitted')}</span>
          <span className={styles.summarySub}>
            {count('approved')} approved · {count('rejected')} rejected
            {ffaCount > 0 && ` · ${ffaCount} FFA (tracking)`}
          </span>
        </div>
        <div className={styles.summaryTile}>
          <span className={styles.summaryLabel}>Alliances</span>
          <span className={styles.summaryValue}>{groups.length}</span>
          <span className={styles.summarySub}>Sending players</span>
        </div>
      </div>

      {groups.length === 0 ? (
        <p className={styles.muted}>
          No alliance has submitted players for{' '}
          {data.transferNumber != null ? `transfer #${data.transferNumber}` : 'this transfer'} yet.
        </p>
      ) : (
        groups.map((group) => {
          const first = group[0];
          const waiting = group.filter((c) => c.status === 'submitted' && c.passType !== 'ffa').length;
          return (
            <section key={first.allianceId} className={styles.allianceGroup}>
              <h2 className={styles.groupTitle}>
                [{first.allianceTag}]{first.allianceName}
                <span className={styles.groupCount}>
                  {group.length} player{group.length === 1 ? '' : 's'}
                  {waiting > 0 && ` · ${waiting} waiting`}
                </span>
              </h2>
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
                      <th>Status</th>
                      <th>Decision</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.map((c, index) => {
                      const state = capState(c, cap);
                      const busy = busyId === c.id;
                      const blockedSpecial = c.passType === 'special' && specialsFull && c.status !== 'approved';
                      const cantApprove = state === 'over' || blockedSpecial;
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
                              onChange={(e) => decide(c, { passType: e.target.value as TransferPass })}
                              aria-label={`Transfer pass of ${c.name}`}
                            >
                              {TRANSFER_PASSES.map((pass) => (
                                <option key={pass} value={pass}>
                                  {PASS_SHORT_LABELS[pass]}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>{c.passesNeeded ?? '—'}</td>
                          {TRANSFER_CHECKS.map((check) => (
                            <td key={check.key}>
                              <YesNo value={c[check.key]} />
                            </td>
                          ))}
                          <td>
                            <StatusBadge status={c.status} passType={c.passType} short />
                          </td>
                          <td>
                            {c.passType === 'ffa' ? (
                              <span className={styles.trackingOnly} title={FFA_STATUS_TEXT}>
                                Tracking only
                              </span>
                            ) : (
                              <div className={styles.decision}>
                                {c.status !== 'approved' && (
                                  <button
                                    type="button"
                                    className={styles.approveButton}
                                    disabled={busy || cantApprove}
                                    onClick={() => decide(c, { status: 'approved' })}
                                    title={
                                      state === 'over'
                                        ? 'Over the Transfer Cap: mark a Special Transfer Pass or reject'
                                        : blockedSpecial
                                          ? `All ${MAX_SPECIAL_PASSES} Special Transfer Passes are approved`
                                          : 'Approve'
                                    }
                                  >
                                    Approve
                                  </button>
                                )}
                                {c.status !== 'rejected' && (
                                  <button
                                    type="button"
                                    className={styles.rejectButton}
                                    disabled={busy}
                                    onClick={() => decide(c, { status: 'rejected' })}
                                  >
                                    Reject
                                  </button>
                                )}
                                {c.status !== 'submitted' && (
                                  <button
                                    type="button"
                                    className={styles.undoButton}
                                    disabled={busy}
                                    onClick={() => decide(c, { status: 'submitted' })}
                                    title="Undo the decision"
                                  >
                                    Undo
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })
      )}

      <Dialog isOpen={viewing != null} onClose={() => setViewing(null)} title={viewing?.name ?? ''}>
        {viewing && <TransferDetails candidate={viewing} cap={cap} capLabel="Transfer Cap" />}
      </Dialog>
    </>
  );
}
