'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Alliance } from '@/types';
import {
  KingdomGameAlliance,
  addKingdomGameAlliances,
  fetchKingdomGameAlliances,
  findAppAlliance,
} from '@/utils/allianceImport';
import { getAllianceSlug } from '@/utils/allianceSlug';
import { formatAllianceLabel } from '@/utils/allianceLabel';
import { formatCompactPower, formatNumbers } from '@/utils/formatNumbers';
import formStyles from './AllianceForm.module.css';
import addStyles from './AddAllianceForm.module.css';
import styles from './KingdomAlliancePicker.module.css';

interface KingdomAlliancePickerProps {
  kingdomId: number;
  /** The kingdom's alliances in the app (marked as added) */
  alliances: Alliance[];
  /** Busy while saving (e.g. to keep the dialog open) */
  onBusyChange?: (busy: boolean) => void;
  /** After alliances were added (e.g. reload the page) */
  onAdded: () => Promise<void> | void;
  onClose: () => void;
}

/**
 * The kingdom's alliances in the game (top 100 by power): pick the ones to add. Only the
 * alliances are saved; their players are pulled afterwards with Update Alliance on each one.
 */
export default function KingdomAlliancePicker({
  kingdomId,
  alliances,
  onBusyChange,
  onAdded,
  onClose,
}: KingdomAlliancePickerProps) {
  const [list, setList] = useState<KingdomGameAlliance[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [result, setResult] = useState<{ added: Alliance[]; failed: { tag: string; error: string }[] } | null>(null);

  useEffect(() => {
    let isMounted = true;
    fetchKingdomGameAlliances(kingdomId)
      .then((rows) => isMounted && setList(rows))
      .catch((err) => isMounted && setLoadError(err instanceof Error ? err.message : 'Failed to load the alliances'));
    return () => {
      isMounted = false;
    };
  }, [kingdomId]);

  useEffect(() => {
    onBusyChange?.(isSaving);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSaving]);

  const rows = useMemo(
    () => (list ?? []).map((game) => ({ game, inApp: findAppAlliance(alliances, game) ?? null })),
    [list, alliances],
  );
  const term = search.trim().toLowerCase();
  const visible = term
    ? rows.filter(({ game }) => game.tag.toLowerCase().includes(term) || game.name.toLowerCase().includes(term))
    : rows;
  const addable = visible.filter((r) => !r.inApp);
  const allVisibleSelected = addable.length > 0 && addable.every((r) => selected.has(r.game.aid));

  const toggle = (aid: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(aid)) next.delete(aid);
      else next.add(aid);
      return next;
    });

  const toggleAll = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      addable.forEach((r) => (allVisibleSelected ? next.delete(r.game.aid) : next.add(r.game.aid)));
      return next;
    });

  const handleAdd = async () => {
    const picked = rows.filter((r) => !r.inApp && selected.has(r.game.aid)).map((r) => r.game);
    if (picked.length === 0) return;
    setIsSaving(true);
    try {
      const saved = await addKingdomGameAlliances(kingdomId, picked);
      await onAdded();
      setResult(saved);
      setSelected(new Set());
    } catch (err) {
      setResult({ added: [], failed: [{ tag: '', error: err instanceof Error ? err.message : 'Failed' }] });
    } finally {
      setIsSaving(false);
    }
  };

  if (result) {
    return (
      <div className={`${formStyles.form} ${styles.resultView}`}>
        {result.added.length > 0 && (
          <div className={addStyles.success} role="status">
            <strong>
              {result.added.length} alliance{result.added.length === 1 ? '' : 's'} added
            </strong>
            <span>
              Their players aren&apos;t imported yet: open an alliance and use Update Alliance to pull its players
              from the game.
            </span>
          </div>
        )}
        {result.added.length > 0 && (
          <ul className={styles.addedList}>
            {result.added.map((a) => (
              <li key={a.id}>
                <Link href={`/${kingdomId}/${getAllianceSlug(Number(a.id))}`} className={styles.allianceLink}>
                  {formatAllianceLabel(a)}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {result.failed.length > 0 && (
          <div className={addStyles.error} role="alert">
            <strong>{result.failed.length} couldn&apos;t be added</strong>
            {result.failed.map((f) => (
              <span key={f.tag || f.error}>
                {f.tag && `[${f.tag}] `}
                {f.error}
              </span>
            ))}
          </div>
        )}
        <div className={`${formStyles.actions} ${styles.bottomActions}`}>
          <button type="button" className={formStyles.cancelButton} onClick={() => setResult(null)}>
            Back to the list
          </button>
          <button type="button" className={formStyles.saveButton} onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={formStyles.form}>
      <p className={addStyles.intro}>
        Kingdom {kingdomId}&apos;s alliances in the game, strongest first (the top 100). Pick the ones to add: only the
        alliances are saved. Pull each one&apos;s players afterwards with Update Alliance on its page.
      </p>

      {loadError ? (
        <div className={addStyles.error} role="alert">
          <strong>Couldn&apos;t load the alliances</strong>
          <span>{loadError}</span>
        </div>
      ) : !list ? (
        <div className={addStyles.progress} aria-live="polite">
          <span className={addStyles.spinner} aria-hidden="true" />
          Loading the kingdom&apos;s alliances from the game...
        </div>
      ) : list.length === 0 ? (
        <p className={styles.muted}>No alliances in this kingdom in the game.</p>
      ) : (
        <>
          <div className={styles.toolbar}>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by tag or name..."
              className={formStyles.input}
              aria-label="Search alliances"
            />
            <span className={styles.count}>
              {rows.filter((r) => r.inApp).length} of {rows.length} in the app
            </span>
          </div>

          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th className={styles.checkCell}>
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleAll}
                      disabled={addable.length === 0 || isSaving}
                      aria-label="Select all alliances not in the app"
                    />
                  </th>
                  <th>#</th>
                  <th>Alliance</th>
                  <th className={styles.num}>Power</th>
                  <th className={styles.num}>Members</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(({ game, inApp }) => (
                  <tr
                    key={game.aid}
                    className={inApp ? styles.inAppRow : selected.has(game.aid) ? styles.selectedRow : undefined}
                    onClick={() => !inApp && !isSaving && toggle(game.aid)}
                  >
                    <td className={styles.checkCell}>
                      {inApp ? (
                        <span className={styles.inAppBadge} title="Already in the app">
                          ✓
                        </span>
                      ) : (
                        <input
                          type="checkbox"
                          checked={selected.has(game.aid)}
                          onChange={() => toggle(game.aid)}
                          onClick={(e) => e.stopPropagation()}
                          disabled={isSaving}
                          aria-label={`Add [${game.tag}]${game.name}`}
                        />
                      )}
                    </td>
                    <td className={styles.rank}>{game.rank}</td>
                    <td>
                      {inApp ? (
                        <Link
                          href={`/${kingdomId}/${getAllianceSlug(Number(inApp.id))}`}
                          className={styles.allianceLink}
                          onClick={(e) => e.stopPropagation()}
                        >
                          [{game.tag}]{game.name}
                        </Link>
                      ) : (
                        <span className={styles.allianceName}>
                          [{game.tag}]{game.name}
                        </span>
                      )}
                      {game.leaderName && <span className={styles.leader}>{game.leaderName}</span>}
                    </td>
                    <td className={styles.num} title={formatNumbers(game.power)}>
                      {formatCompactPower(game.power)}
                    </td>
                    <td className={styles.num}>{game.memberCount ?? '—'}</td>
                  </tr>
                ))}
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={5} className={styles.muted}>
                      No alliance matches &quot;{search}&quot;.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {isSaving && (
        <div className={addStyles.progress} aria-live="polite">
          <span className={addStyles.spinner} aria-hidden="true" />
          Adding the alliances...
        </div>
      )}

      <div className={formStyles.actions}>
        <button type="button" className={formStyles.cancelButton} onClick={onClose} disabled={isSaving}>
          Close
        </button>
        <button
          type="button"
          className={formStyles.saveButton}
          onClick={handleAdd}
          disabled={selected.size === 0 || isSaving}
        >
          {isSaving ? 'Adding...' : `Add selected${selected.size > 0 ? ` (${selected.size})` : ''}`}
        </button>
      </div>
    </div>
  );
}
