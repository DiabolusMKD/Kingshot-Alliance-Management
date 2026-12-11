'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Player } from '@/types';
import {
  generateKingKey,
  getKingdomRuler,
  KingdomRulerChange,
  KingdomRulerInfo,
  setKingdomRuler,
} from '@/utils/kingdomService';
import { getAllKingdomPlayers, getPlayersByIds } from '@/utils/playerService';
import Dialog from './Dialog';
import PlayerIdentity from './PlayerIdentity';
import PlayerPicker from './PlayerPicker';
import { useCanEdit } from './EditMode';
import { useToast } from './Toast';
import styles from './KingdomRulers.module.css';

type Picking = 'king' | 'highKing' | null;

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

async function fetchRuler(kingdomId: number): Promise<{ info: KingdomRulerInfo; ruler: Player | null }> {
  const info = await getKingdomRuler(kingdomId);
  const ruler = info.ruler ? ((await getPlayersByIds([info.ruler.playerId]))[0] ?? null) : null;
  return { info, ruler };
}

/**
 * The kingdom's King or High King; each rules for two weeks. Everyone sees it; god picks the
 * ruler and generates the ruler's link (King key; it stops working when the term ends).
 *
 * The last KvK decides who can be picked: for two weeks after a kingdom won on both preparation
 * and battle, only a High King from the winning kingdom, shown on both kingdoms' pages;
 * otherwise only a King from this kingdom.
 */
export default function KingdomRulers({ kingdomId }: { kingdomId: number }) {
  const canEdit = useCanEdit();
  const toast = useToast();
  const [info, setInfo] = useState<KingdomRulerInfo | null>(null);
  const [ruler, setRuler] = useState<Player | null>(null);
  const [picking, setPicking] = useState<Picking>(null);
  // Candidates per kingdom, loaded once when first needed
  const [candidates, setCandidates] = useState<{ kingdomId: number; players: Player[] } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [kingLink, setKingLink] = useState<{ url: string; kingdomId: number } | null>(null);

  const load = useCallback(async () => {
    const result = await fetchRuler(kingdomId);
    setInfo(result.info);
    setRuler(result.ruler);
  }, [kingdomId]);

  useEffect(() => {
    let isMounted = true;
    fetchRuler(kingdomId)
      .then((result) => {
        if (!isMounted) return;
        setInfo(result.info);
        setRuler(result.ruler);
      })
      .catch((error) => console.error('Failed to load the kingdom ruler:', error));
    return () => {
      isMounted = false;
    };
  }, [kingdomId]);

  const rule = info?.rule ?? { kind: 'king' as const };
  // King: a player of this kingdom. High King: a player of the kingdom that won the KvK.
  const pickFrom = picking === 'highKing' && rule.kind === 'highKing' ? rule.fromKingdom : kingdomId;

  useEffect(() => {
    if (picking === null || candidates?.kingdomId === pickFrom) return;
    getAllKingdomPlayers(pickFrom)
      .then((players) => setCandidates({ kingdomId: pickFrom, players }))
      .catch((error) => toast.error(error instanceof Error ? error.message : 'Failed to load players'));
  }, [picking, pickFrom, candidates, toast]);

  const save = async (change: KingdomRulerChange, message: string) => {
    setIsSaving(true);
    try {
      await setKingdomRuler(kingdomId, change);
      await load();
      setPicking(null);
      toast.success(message);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save the ruler');
    } finally {
      setIsSaving(false);
    }
  };

  const handleGenerateLink = async () => {
    const replacing = `Generate a new ${title} link? The previous link stops working.`;
    if (!window.confirm(replacing)) return;
    setIsSaving(true);
    try {
      const { key, kingdomId: keyKingdom } = await generateKingKey(kingdomId);
      setKingLink({
        url: `${window.location.origin}/${keyKingdom}?mode=${encodeURIComponent(key)}`,
        kingdomId: keyKingdom,
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to generate the King link');
    } finally {
      setIsSaving(false);
    }
  };

  const copyLink = async () => {
    if (!kingLink) return;
    try {
      await navigator.clipboard.writeText(kingLink.url);
      toast.success(`${title} link copied`);
    } catch {
      toast.error('Copy failed: select the link and copy it by hand');
    }
  };

  const isKing = info?.ruler?.kind === 'king';
  const isHighKing = info?.ruler?.kind === 'highKing';
  const title = isHighKing ? 'High King' : 'King';
  const until = info?.ruler?.until ?? null;
  const termEnded = info?.ruler?.termEnded ?? false;
  const highKingWindow = rule.kind === 'highKing' ? rule : null;
  const ruleNote = highKingWindow
    ? highKingWindow.fromKingdom === kingdomId
      ? `Won the last KvK on preparation and battle: a High King from this kingdom rules Kingdom ${kingdomId} and Kingdom ${highKingWindow.otherKingdom} until ${formatDate(highKingWindow.until)}.`
      : `Lost the last KvK on preparation and battle: a High King from Kingdom ${highKingWindow.fromKingdom} rules until ${formatDate(highKingWindow.until)}; then a King can be set again.`
    : null;

  return (
    <section className={styles.rulers}>
      <div className={styles.info}>
        {/* Crown + "KING", then the player */}
        <span className={styles.title}>
          <svg className={styles.crown} viewBox="0 0 24 24" aria-hidden="true">
            {/* Gold crown: five-point band with jewels */}
            <path
              className={styles.crownBody}
              d="M3 8.5l4.2 3.6L12 5l4.8 7.1L21 8.5l-1.8 9.3a1.5 1.5 0 0 1-1.5 1.2H6.3a1.5 1.5 0 0 1-1.5-1.2z"
            />
            <rect className={styles.crownBand} x="5.2" y="15.2" width="13.6" height="2" rx="0.6" />
            <circle className={styles.crownTip} cx="3" cy="7.6" r="1.4" />
            <circle className={styles.crownTip} cx="12" cy="3.9" r="1.4" />
            <circle className={styles.crownTip} cx="21" cy="7.6" r="1.4" />
            <circle className={styles.crownJewel} cx="12" cy="12.4" r="1.5" />
          </svg>
          <span className={styles.label}>{title}</span>
        </span>
        {ruler ? (
          <Link href={`/${ruler.kingdomId}/players/${ruler.playerId}`} className={styles.rulerLink}>
            <PlayerIdentity player={ruler} label={ruler.aliasName || ruler.name} />
            {isHighKing && Number(ruler.kingdomId) !== kingdomId && (
              <span className={styles.from}>from Kingdom {ruler.kingdomId}</span>
            )}
          </Link>
        ) : (
          <span className={styles.none}>No ruler set</span>
        )}
        {ruler && until && (
          <span className={styles.term}>
            {termEnded ? `Term ended ${formatDate(until)}` : `Until ${formatDate(until)}`}
          </span>
        )}
        {ruleNote && <span className={styles.ruleNote}>{ruleNote}</span>}
      </div>

      {canEdit && (
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.button}
            onClick={() => setPicking('king')}
            disabled={isSaving || rule.kind === 'highKing'}
            title={rule.kind === 'highKing' ? "Only a High King can rule until the High King's term ends" : undefined}
          >
            {isKing ? 'Change King' : 'Set King'}
          </button>
          <button
            type="button"
            className={styles.button}
            onClick={() => setPicking('highKing')}
            disabled={isSaving || rule.kind !== 'highKing'}
            title={
              rule.kind !== 'highKing'
                ? 'Only after a KvK won (or lost) on both preparation and battle, for two weeks'
                : undefined
            }
          >
            {isHighKing ? 'Change High King' : 'Set High King'}
          </button>
          {(isKing || isHighKing) && !termEnded && (
            <button type="button" className={styles.button} onClick={handleGenerateLink} disabled={isSaving}>
              Generate {title} link
            </button>
          )}
          {(isKing || isHighKing) && (
            <button
              type="button"
              className={`${styles.button} ${styles.danger}`}
              onClick={() => window.confirm(`Remove the ${title}?`) && save({ clear: true }, `${title} removed`)}
              disabled={isSaving}
            >
              Remove
            </button>
          )}
        </div>
      )}
      {canEdit && info?.ruleError && (
        <p className={styles.ruleNote}>Couldn&apos;t check the last KvK ({info.ruleError}).</p>
      )}

      <Dialog
        isOpen={picking !== null}
        title={picking === 'king' ? `King of Kingdom ${kingdomId}` : `High King of Kingdom ${kingdomId}`}
        onClose={() => setPicking(null)}
        closeDisabled={isSaving}
      >
        <p className={styles.hint}>
          {picking === 'king'
            ? 'A player of this kingdom, for two weeks. Generate the King link afterwards to give them the King features.'
            : highKingWindow
              ? `A player of Kingdom ${highKingWindow.fromKingdom}, ruling Kingdom ${highKingWindow.fromKingdom} and Kingdom ${highKingWindow.otherKingdom} until ${formatDate(highKingWindow.until)}. Generate the High King link afterwards: the King features of Kingdom ${highKingWindow.fromKingdom}, whose Jail also takes players of Kingdom ${highKingWindow.otherKingdom}.`
              : ''}{' '}
          Changing the ruler turns off the current King link.
        </p>
        {candidates?.kingdomId === pickFrom ? (
          <PlayerPicker
            players={candidates.players}
            disabled={isSaving}
            describe={picking === 'highKing' ? (p) => <span>K{p.kingdomId}</span> : undefined}
            onPick={(p) =>
              save(
                picking === 'highKing' ? { highKingPlayerId: Number(p.id) } : { kingPlayerId: Number(p.id) },
                `${p.aliasName || p.name} is now ${picking === 'highKing' ? 'High King' : 'King'}`
              )
            }
          />
        ) : (
          <p className={styles.hint}>Loading players...</p>
        )}
      </Dialog>

      <Dialog isOpen={kingLink !== null} title={`${title} link`} onClose={() => setKingLink(null)}>
        <p className={styles.hint}>
          Send this link to the {title}. It turns on the King features of Kingdom {kingLink?.kingdomId} in their
          browser: kingdom-wide gift codes, updating every player and the Jail
          {isHighKing && highKingWindow
            ? ` (which also takes players of Kingdom ${
                kingLink?.kingdomId === highKingWindow.fromKingdom
                  ? highKingWindow.otherKingdom
                  : highKingWindow.fromKingdom
              })`
            : ''}
          . It stops working when the term ends{until ? ` (${formatDate(until)})` : ''} or the ruler changes. It is
          shown only once; generate a new one to revoke it.
        </p>
        <div className={styles.linkRow}>
          <input className={styles.linkInput} value={kingLink?.url ?? ''} readOnly onFocus={(e) => e.target.select()} />
          <button type="button" className={styles.button} onClick={copyLink}>
            Copy
          </button>
        </div>
      </Dialog>
    </section>
  );
}
