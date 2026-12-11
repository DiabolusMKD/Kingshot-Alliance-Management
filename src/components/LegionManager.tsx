'use client';

import { useState, useEffect } from 'react';
import { Player, Legion } from '@/types';
import styles from './LegionManager.module.css';

interface LegionManagerProps {
  players: Player[];
  powerKey: 'swordlandPower' | 'trialliancePower';
  eventName: string;
  onSave: (legion1: Player[], legion2: Player[]) => void;
}

export default function LegionManager({ players, powerKey, eventName, onSave }: LegionManagerProps) {
  const [legions, setLegions] = useState<Legion>({
    none: [],
    legion1: [],
    legion2: [],
    substituteLegion1: [],
    substituteLegion2: [],
  });

  const [generatedString, setGeneratedString] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  const filterPlayersBySearch = (playerList: Player[]): Player[] => {
    return playerList.filter(
      (player) =>
        player.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        player.aliasName.toLowerCase().includes(searchTerm.toLowerCase())
    );
  };

  useEffect(() => {
    setLegions({
      none: players,
      legion1: [],
      legion2: [],
      substituteLegion1: [],
      substituteLegion2: [],
    });
  }, [players]);

  const getPowerValue = (player: Player): number => {
    return powerKey === 'swordlandPower' ? player.swordlandPower : player.trialliancePower;
  };

  const handlePlayerMove = (playerId: string, fromLegion: keyof Legion, toLegion: keyof Legion) => {
    const player = legions[fromLegion].find((p) => p.id === playerId);
    if (!player) return;

    setLegions((prev) => ({
      ...prev,
      [fromLegion]: prev[fromLegion].filter((p) => p.id !== playerId),
      [toLegion]: [...prev[toLegion], player],
    }));
  };

  const handleGenerateString = () => {
    const splitLegion = (players: Player[]) => {
      const middleIndex = Math.floor(players.length / 2);

      // If odd, support gets more players
      const offense = players.slice(0, middleIndex);
      const support = players.slice(middleIndex);

      return { offense, support };
    };

    const legion1Split = splitLegion(legions.legion1);
    const legion2Split = splitLegion(legions.legion2);

    const formatPlayers = (players: Player[]) => players.map((p) => p.name).join(', ') || 'None';

    const fullString = `Legion 1 assignments:
OFFENSE: ${formatPlayers(legion1Split.offense)}
SUPPORT: ${formatPlayers(legion1Split.support)}
Substitutes: ${formatPlayers(legions.substituteLegion1)}

Legion 2 assignments:
OFFENSE: ${formatPlayers(legion2Split.offense)}
SUPPORT: ${formatPlayers(legion2Split.support)}
Substitutes: ${formatPlayers(legions.substituteLegion2)}`;

    setGeneratedString(fullString);
  };

  const handleSave = () => {
    onSave(legions.legion1, legions.legion2);
  };

  return (
    <div className={styles.container}>
      <div className={styles.searchWrapper}>
        <input
          type="text"
          placeholder="Search by player name or ID..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className={styles.searchInput}
        />
      </div>
      <div className={styles.tablesWrapper}>
        {/* Main table - All Players */}
        <div className={styles.tableSection}>
          <h3 className={styles.tableTitle}>All Players</h3>
          <div className={styles.tableContainer}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Power</th>
                  <th>Legion</th>
                </tr>
              </thead>
              <tbody>
                {filterPlayersBySearch(legions.none).map((player) => (
                  <tr key={player.id}>
                    <td>{player.name}</td>
                    <td>{getPowerValue(player)}</td>
                    <td>
                      <select
                        value="none"
                        onChange={(e) => handlePlayerMove(player.id, 'none', e.target.value as keyof Legion)}
                        className={styles.select}
                      >
                        <option value="none">None</option>
                        <option value="legion1">Legion 1</option>
                        <option value="substituteLegion1">Substitute Legion 1</option>
                        <option value="legion2">Legion 2</option>
                        <option value="substituteLegion2">Substitute Legion 2</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filterPlayersBySearch(legions.none).length === 0 && (
              <div className={styles.emptyMessage}>
                {searchTerm ? 'No players match your search.' : 'No unassigned players'}
              </div>
            )}
          </div>
        </div>

        {/* Side tables - Legions */}
        <div className={styles.legionsWrapper}>
          {/* Legion 1 */}
          <div className={styles.tableSection}>
            <h3 className={styles.tableTitle}>Legion 1</h3>
            <div className={styles.tableContainer}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Power</th>
                    <th>Legion</th>
                  </tr>
                </thead>
                <tbody>
                  {filterPlayersBySearch(legions.legion1).map((player) => (
                    <tr key={player.id}>
                      <td>{player.name}</td>
                      <td>{getPowerValue(player)}</td>
                      <td>
                        <select
                          value="legion1"
                          onChange={(e) => handlePlayerMove(player.id, 'legion1', e.target.value as keyof Legion)}
                          className={styles.select}
                        >
                          <option value="none">None</option>
                          <option value="legion1">Legion 1</option>
                          <option value="substituteLegion1">Substitute Legion 1</option>
                          <option value="legion2">Legion 2</option>
                          <option value="substituteLegion2">Substitute Legion 2</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filterPlayersBySearch(legions.legion1).length === 0 && (
                <div className={styles.emptyMessage}>
                  {searchTerm ? 'No players match your search.' : 'No players assigned'}
                </div>
              )}
            </div>
          </div>

          {/* Legion 2 */}
          <div className={styles.tableSection}>
            <h3 className={styles.tableTitle}>Legion 2</h3>
            <div className={styles.tableContainer}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Power</th>
                    <th>Legion</th>
                  </tr>
                </thead>
                <tbody>
                  {filterPlayersBySearch(legions.legion2).map((player) => (
                    <tr key={player.id}>
                      <td>{player.name}</td>
                      <td>{getPowerValue(player)}</td>
                      <td>
                        <select
                          value="legion2"
                          onChange={(e) => handlePlayerMove(player.id, 'legion2', e.target.value as keyof Legion)}
                          className={styles.select}
                        >
                          <option value="none">None</option>
                          <option value="legion1">Legion 1</option>
                          <option value="legion2">Legion 2</option>
                          <option value="substituteLegion1">Substitute Legion 1</option>
                          <option value="substituteLegion2">Substitute Legion 2</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filterPlayersBySearch(legions.legion2).length === 0 && (
                <div className={styles.emptyMessage}>
                  {searchTerm ? 'No players match your search.' : 'No players assigned'}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Actions */}
      <div className={styles.actions}>
        <button onClick={handleGenerateString} className={styles.generateButton}>
          Generate String
        </button>
        <button onClick={handleSave} className={styles.saveButton}>
          Save
        </button>
      </div>

      {/* Generated String TextArea */}
      <div className={styles.textAreaWrapper}>
        <label htmlFor="generatedString" className={styles.label}>
          Generated String
        </label>
        <textarea
          id="generatedString"
          value={generatedString}
          readOnly
          className={styles.textarea}
          placeholder="Generated string will appear here"
        />
      </div>
    </div>
  );
}
