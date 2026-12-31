'use client';

import { useState } from 'react';
import { fetchPlayerFromKingshot } from '@/utils/kingshotApi';
import { formatNumbers } from '@/utils/formatNumbers';
import {
  PASS_LABELS,
  TRANSFER_CHECKS,
  TRANSFER_PASSES,
  TransferCandidate,
  TransferCheckKey,
  TransferDetailsFields,
  TransferPass,
  TransferPlayerData,
} from '@/utils/transfers';
import formStyles from './PlayerForm.module.css';
import styles from './TransferPlayerForm.module.css';

export interface TransferPlayerFormResult {
  /** Game data: set on add, and on edit after Refresh from the game */
  player?: TransferPlayerData;
  mysticTrialScore: number | null;
  passType: TransferPass;
  /** Passes needed and the Yes / No checks */
  details: TransferDetailsFields;
}

/** A Yes / No field of the form: '' = not filled in */
type YesNoText = '' | 'yes' | 'no';
const toYesNoText = (value: boolean | null | undefined): YesNoText => (value == null ? '' : value ? 'yes' : 'no');
const fromYesNoText = (value: YesNoText) => (value === '' ? null : value === 'yes');

interface TransferPlayerFormProps {
  /** Edit an existing player of the list; omitted to add one */
  candidate?: TransferCandidate;
  /** The alliance's kingdom: its own players can't be added */
  kingdomId: number;
  onSubmit: (result: TransferPlayerFormResult) => Promise<void>;
  onCancel: () => void;
}

const toPlayerData = (c: TransferCandidate): TransferPlayerData => ({
  playerId: c.playerId,
  name: c.name,
  profilePhoto: c.profilePhoto,
  levelImage: c.levelImage,
  level: c.level,
  power: c.power,
  kingdom: c.currentKingdomId,
  alliance: c.currentAllianceTag ? { tag: c.currentAllianceTag, name: c.currentAllianceName ?? '' } : null,
});

/** Add a player to the transfer list by in-game id (looked up in the game), or edit one */
export default function TransferPlayerForm({ candidate, kingdomId, onSubmit, onCancel }: TransferPlayerFormProps) {
  const isEdit = !!candidate;
  const [playerId, setPlayerId] = useState(candidate?.playerId ?? '');
  const [player, setPlayer] = useState<TransferPlayerData | null>(candidate ? toPlayerData(candidate) : null);
  const [refreshed, setRefreshed] = useState(false);
  const [mysticTrialScore, setMysticTrialScore] = useState(
    candidate?.mysticTrialScore != null ? String(candidate.mysticTrialScore) : ''
  );
  const [passType, setPassType] = useState<TransferPass>(candidate?.passType ?? 'ordinary');
  const [passesNeeded, setPassesNeeded] = useState(
    candidate?.passesNeeded != null ? String(candidate.passesNeeded) : ''
  );
  const [checks, setChecks] = useState<Record<TransferCheckKey, YesNoText>>({
    hasEnoughPasses: toYesNoText(candidate?.hasEnoughPasses),
    playerConfirmed: toYesNoText(candidate?.playerConfirmed),
    writtenInvite: toYesNoText(candidate?.writtenInvite),
  });
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lookup = async () => {
    const id = playerId.trim();
    if (!/^\d+$/.test(id)) {
      setError('Enter the player ID (numbers only)');
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const data = await fetchPlayerFromKingshot(id);
      if (!isEdit && data.kingdom === kingdomId) {
        setError(`${data.name} is already in Kingdom ${kingdomId}: transfers are for players of other kingdoms.`);
        return;
      }
      setPlayer({
        playerId: data.playerId || id,
        name: data.name,
        profilePhoto: data.profilePhoto,
        levelImage: data.levelImage,
        level: data.level,
        power: data.power,
        kingdom: data.kingdom,
        alliance: data.alliance ?? null,
      });
      setRefreshed(true);
    } catch (err) {
      setError(
        `Player ${id} wasn't found in the game${err instanceof Error && err.message ? ` (${err.message})` : ''}.`
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!player) {
      await lookup();
      return;
    }
    const trial = mysticTrialScore.trim() === '' ? null : Number(mysticTrialScore);
    if (trial != null && !(Number.isFinite(trial) && trial >= 0)) {
      setError('The Mystic Trial score must be a positive number');
      return;
    }
    const passes = passesNeeded.trim() === '' ? null : Number(passesNeeded);
    if (passes != null && !(Number.isInteger(passes) && passes >= 0)) {
      setError('The number of Transfer Passes must be a whole number');
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      await onSubmit({
        player: !isEdit || refreshed ? player : undefined,
        mysticTrialScore: trial != null ? Math.round(trial) : null,
        passType,
        details: {
          passesNeeded: passes,
          hasEnoughPasses: fromYesNoText(checks.hasEnoughPasses),
          playerConfirmed: fromYesNoText(checks.playerConfirmed),
          writtenInvite: fromYesNoText(checks.writtenInvite),
        },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form className={formStyles.form} onSubmit={handleSubmit}>
      <div className={formStyles.formGroup}>
        <label htmlFor="transferPlayerId" className={formStyles.label}>
          Player ID <span className={formStyles.required}>*</span>
        </label>
        <div className={formStyles.inputWithButton}>
          <input
            id="transferPlayerId"
            className={formStyles.input}
            value={playerId}
            onChange={(e) => {
              setPlayerId(e.target.value);
              if (!isEdit) setPlayer(null);
              setError(null);
            }}
            placeholder="In-game player ID"
            inputMode="numeric"
            readOnly={isEdit}
            autoFocus={!isEdit}
          />
          <button type="button" className={formStyles.refetchButton} onClick={lookup} disabled={isLoading}>
            {isLoading ? 'Loading…' : isEdit ? 'Refresh from the game' : 'Find player'}
          </button>
        </div>
      </div>

      {error && <div className={formStyles.errorMessage}>{error}</div>}

      {player && (
        <>
          <div className={styles.preview}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={player.profilePhoto || '/images/default-profile.png'} alt="" className={styles.photo} />
            <div className={styles.previewText}>
              <strong>{player.name}</strong>
              <span>
                ID {player.playerId} · Power {player.power != null ? formatNumbers(player.power) : '—'}
              </span>
              <span>
                Kingdom {player.kingdom || '—'} ·{' '}
                {player.alliance ? `[${player.alliance.tag}]${player.alliance.name}` : 'No alliance'}
              </span>
            </div>
          </div>
          {isEdit && refreshed && (
            <div className={formStyles.infoMessage}>Refreshed from the game: save to keep it.</div>
          )}

          <div className={formStyles.formGroup}>
            <label htmlFor="transferMysticTrial" className={formStyles.label}>
              Mystic Trial Score <span className={formStyles.optional}>(optional)</span>
            </label>
            <input
              id="transferMysticTrial"
              type="number"
              min="0"
              className={formStyles.input}
              value={mysticTrialScore}
              onChange={(e) => setMysticTrialScore(e.target.value)}
              placeholder="Unknown"
            />
          </div>

          <div className={formStyles.formGroup}>
            <label htmlFor="transferPass" className={formStyles.label}>
              Transfer pass
            </label>
            <select
              id="transferPass"
              className={formStyles.input}
              value={passType}
              onChange={(e) => setPassType(e.target.value as TransferPass)}
            >
              {TRANSFER_PASSES.map((pass) => (
                <option key={pass} value={pass}>
                  {PASS_LABELS[pass]}
                </option>
              ))}
            </select>
          </div>

          <div className={formStyles.formGroup}>
            <label htmlFor="transferPassesNeeded" className={formStyles.label}>
              Transfer Passes needed <span className={formStyles.optional}>(optional)</span>
            </label>
            <input
              id="transferPassesNeeded"
              type="number"
              min="0"
              step="1"
              className={formStyles.input}
              value={passesNeeded}
              onChange={(e) => setPassesNeeded(e.target.value)}
              placeholder="Unknown"
            />
          </div>

          {TRANSFER_CHECKS.map((check) => (
            <div key={check.key} className={formStyles.formGroup}>
              <label htmlFor={`transfer-${check.key}`} className={formStyles.label}>
                {check.label}
              </label>
              <select
                id={`transfer-${check.key}`}
                className={formStyles.input}
                value={checks[check.key]}
                onChange={(e) => setChecks((c) => ({ ...c, [check.key]: e.target.value as YesNoText }))}
              >
                <option value="">— Not filled in</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </div>
          ))}
        </>
      )}

      <div className={formStyles.actions}>
        <button type="button" onClick={onCancel} className={formStyles.cancelButton}>
          Cancel
        </button>
        <button type="submit" className={formStyles.submitButton} disabled={isLoading || isSaving}>
          {isSaving ? 'Saving…' : !player ? 'Find player' : isEdit ? 'Save' : 'Add to list'}
        </button>
      </div>
    </form>
  );
}
