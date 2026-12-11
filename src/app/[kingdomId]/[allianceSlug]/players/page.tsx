'use client';

import { use, useEffect, useState } from 'react';
import { Alliance, Player } from '@/types';
import Navigation from '@/components/Navigation';
import Breadcrumbs from '@/components/Breadcrumbs';
import PlayersTable from '@/components/PlayersTable';
import PlayersCard from '@/components/PlayersCard';
import PlayerForm, { PlayerFormSubmitMeta } from '@/components/PlayerForm';
import { describeSavedPlayer } from '@/utils/playerFeedback';
import Dialog from '@/components/Dialog';
import { useToast } from '@/components/Toast';
import { usePlayersUpdater } from '@/components/usePlayersUpdater';
import SwordlandPowerDialog from '@/components/SwordlandPowerDialog';
import { useCanEdit } from '@/components/EditMode';
import { getPlayers, createPlayer, updatePlayer } from '@/utils/playerService';
import { getSessionPlayers, setSessionPlayers } from '@/utils/sessionStorageService';
import { getAlliancesByKingdomId } from '@/utils/allianceService';
import { findAllianceBySlug } from '@/utils/allianceSlug';
import { formatAllianceLabel } from '@/utils/allianceLabel';
import { formatNumbers } from '@/utils/formatNumbers';
import { compareByRankThenPower } from '@/utils/allianceRank';
import styles from './page.module.css';

interface PlayersPageProps {
  params: Promise<{ kingdomId: string; allianceSlug: string }>;
}

interface CsvColumn {
  key: string;
  label: string;
  getValue: (player: Player) => string | number;
}

const CSV_COLUMNS: CsvColumn[] = [
  { key: 'playerId', label: 'Player ID', getValue: (p) => p.playerId },
  { key: 'name', label: 'Name', getValue: (p) => p.name },
  { key: 'aliasName', label: 'Alias', getValue: (p) => p.aliasName },
  { key: 'swordlandPower', label: 'Swordland', getValue: (p) => p.swordlandPower },
  { key: 'trialliancePower', label: 'Tri Alliance', getValue: (p) => p.trialliancePower },
  { key: 'power', label: 'Power', getValue: (p) => p.power },
];

export default function PlayersPage({ params }: PlayersPageProps) {
  const { kingdomId, allianceSlug } = use(params);
  const kingdomIdNumber = Number(kingdomId);
  const toast = useToast();
  const canEdit = useCanEdit();

  const [alliance, setAlliance] = useState<Alliance | null | undefined>(undefined);
  const [kingdomAlliances, setKingdomAlliances] = useState<Alliance[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [selectedPlayer, setSelectedPlayer] = useState<Player | undefined>();
  const [isLoading, setIsLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'table' | 'card'>('table');
  const [isExportDialogOpen, setIsExportDialogOpen] = useState(false);
  const [isSwordlandDialogOpen, setIsSwordlandDialogOpen] = useState(false);
  const [selectedColumns, setSelectedColumns] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(CSV_COLUMNS.map((column) => [column.key, true]))
  );

  const loadPlayers = async (allianceId: number) => {
    try {
      setIsLoading(true);
      const allPlayers = await getPlayers(allianceId, kingdomIdNumber);
      // Highest in-game rank first (Leader, R4 ... R1), then strongest
      const activePlayers = allPlayers.sort(compareByRankThenPower);
      setPlayers(activePlayers);
      // Sync with session storage
      setSessionPlayers(activePlayers);
    } catch (error) {
      console.error('Failed to load players:', error);
      // Try to use session storage as fallback
      const sessionPlayers = getSessionPlayers();
      if (sessionPlayers.length > 0) {
        setPlayers(sessionPlayers);
      } else {
        toast.error('Failed to load players. Please ensure Supabase credentials are set in .env.local');
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let isMounted = true;

    getAlliancesByKingdomId(kingdomIdNumber)
      .then((alliances) => {
        if (!isMounted) return;
        setKingdomAlliances(alliances);
        const match = findAllianceBySlug(alliances, allianceSlug) || null;
        setAlliance(match);
        if (match) {
          loadPlayers(match.id);
        } else {
          setIsLoading(false);
        }
      })
      .catch((error) => {
        console.error('Failed to resolve alliance:', error);
        if (isMounted) {
          setAlliance(null);
          setIsLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [kingdomId, allianceSlug]);

  const handleAddPlayer = () => {
    setSelectedPlayer(undefined);
    setIsDialogOpen(true);
  };

  const handleEditPlayer = (player: Player) => {
    setSelectedPlayer(player);
    setIsDialogOpen(true);
  };

  const allianceLabelById = (allianceId?: string | null) => {
    const match = kingdomAlliances.find((a) => String(a.id) === String(allianceId));
    return match ? formatAllianceLabel(match) : '-';
  };

  // One "Label: old -> new" line per field shown in the edit form
  const describePlayerChanges = (before: Player, after: Player, createdAlliance?: Alliance) => {
    const afterAlliance = createdAlliance
      ? `${formatAllianceLabel(createdAlliance)} (new alliance created)`
      : allianceLabelById(after.allianceId);
    const fields: [string, string, string][] = [
      ['Name', before.name, after.name],
      ['Alias', before.aliasName, after.aliasName],
      ['Alliance', allianceLabelById(before.allianceId), afterAlliance],
      ['Power', formatNumbers(before.power), formatNumbers(after.power)],
      ['Swordland', formatNumbers(before.swordlandPower), formatNumbers(after.swordlandPower)],
      ['Tri Alliance', formatNumbers(before.trialliancePower), formatNumbers(after.trialliancePower)],
      ['Level Image', before.levelImage || '-', after.levelImage || '-'],
    ];
    return (
      <>
        <div className={styles.changesTitle}>Updated {after.aliasName || after.name}</div>
        {fields.map(([label, oldValue, newValue]) => (
          <div key={label} className={styles.changeRow}>
            <span className={styles.changeLabel}>{label}</span>
            <span className={styles.changeValues}>
              <span className={styles.changeValue} title={oldValue || '-'}>
                {oldValue || '-'}
              </span>
              <span className={styles.changeArrow}>→</span>
              <span className={styles.changeValue} title={newValue || '-'}>
                {newValue || '-'}
              </span>
            </span>
          </div>
        ))}
      </>
    );
  };

  const handleFormSubmit = async (
    formData: Omit<Player, 'id' | 'created_at' | 'updated_at'>,
    existingPlayerId?: string,
    meta?: PlayerFormSubmitMeta
  ) => {
    if (!alliance) return;
    const createdAlliance = meta?.createdAlliance;
    if (createdAlliance) setKingdomAlliances((prev) => [...prev, createdAlliance]);

    try {
      setIsLoading(true);

      if (selectedPlayer) {
        const updatedPlayer = await updatePlayer(selectedPlayer.id, formData);
        toast.success(describePlayerChanges(selectedPlayer, updatedPlayer, createdAlliance), 10000);
      } else {
        if (existingPlayerId) {
          // Player already exists in the database under another alliance/kingdom —
          // move that row here instead of inserting a duplicate (playerId is unique).
          await updatePlayer(existingPlayerId, formData);
        } else {
          await createPlayer(formData);
        }
        toast.success(describeSavedPlayer('Added', formData, kingdomAlliances, createdAlliance));
      }

      setIsDialogOpen(false);
      setSelectedPlayer(undefined);
      // Reload from the database so the view reflects alliance moves, sorting, etc.
      await loadPlayers(alliance.id);
    } catch (error) {
      console.error('Failed to save player:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to save player');
    } finally {
      setIsLoading(false);
    }
  };

  const {
    startUpdate,
    isUpdating: isUpdatingPlayers,
    dialog: updatePlayersDialog,
  } = usePlayersUpdater({
    kingdomId: kingdomIdNumber,
    kingdomAlliances,
    onFinished: async () => {
      if (alliance) await loadPlayers(alliance.id);
    },
  });

  const handleFormCancel = () => {
    setIsDialogOpen(false);
    setSelectedPlayer(undefined);
  };

  const toggleExportColumn = (key: string) => {
    setSelectedColumns((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const exportToCSV = () => {
    const columns = CSV_COLUMNS.filter((column) => selectedColumns[column.key]);
    if (columns.length === 0) return;

    const csvContent = [
      columns.map((column) => column.label),
      ...players.map((p) => columns.map((column) => column.getValue(p))),
    ];
    // Quote every cell so spreadsheet apps treat values like "008" as text
    // instead of silently converting them to numbers and dropping the zeros.
    const csvString = csvContent
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', 'players.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setIsExportDialogOpen(false);
  };

  if (alliance === null) {
    return (
      <>
        <Navigation />
        <main className={styles.main}>
          <div className={styles.container}>
            <Breadcrumbs />
            <p>Alliance not found.</p>
          </div>
        </main>
      </>
    );
  }

  if (isLoading) {
    return (
      <>
        <Navigation />
        <main className={styles.main}>
          <div className={styles.container}>
            <Breadcrumbs />
            <p>Loading players...</p>
          </div>
        </main>
      </>
    );
  }

  return (
    <>
      <Navigation />
      <main className={styles.main}>
        <div className={styles.container}>
          <Breadcrumbs />
          <div className={styles.header}>
            <div className={styles.headerActions}>
              <div className={styles.viewSwitcher}>
                <button
                  className={`${styles.viewButton} ${viewMode === 'table' ? styles.active : ''}`}
                  onClick={() => setViewMode('table')}
                  title="Table view"
                >
                  ⊞ Table
                </button>
                <button
                  className={`${styles.viewButton} ${viewMode === 'card' ? styles.active : ''}`}
                  onClick={() => setViewMode('card')}
                  title="Card view"
                >
                  ≣ Card
                </button>
              </div>
              {canEdit && (
                <>
                  <button onClick={handleAddPlayer} className={styles.addButton}>
                    + Add Player
                  </button>
                  <button
                    onClick={() => startUpdate(players)}
                    className={styles.secondaryButton}
                    disabled={isUpdatingPlayers || players.length === 0}
                  >
                    {isUpdatingPlayers ? 'Updating...' : 'Update All Players'}
                  </button>
                  <button
                    onClick={() => setIsSwordlandDialogOpen(true)}
                    className={styles.secondaryButton}
                    disabled={players.length === 0}
                  >
                    Update Swordland Power
                  </button>
                </>
              )}
            </div>
          </div>

          {viewMode === 'table' ? (
            <PlayersTable
              players={players}
              alliances={kingdomAlliances}
              onEdit={handleEditPlayer}
              // Every player here is in this alliance
              showAllianceColumn={false}
            />
          ) : (
            // Cards open the player page (edit from there)
            <PlayersCard players={players} />
          )}

          <button className={styles.exportButton} onClick={() => setIsExportDialogOpen(true)}>
            Export to CSV
          </button>
        </div>
      </main>

      {updatePlayersDialog}

      <SwordlandPowerDialog
        isOpen={isSwordlandDialogOpen}
        players={players}
        onClose={() => setIsSwordlandDialogOpen(false)}
        onSaved={async () => {
          if (alliance) await loadPlayers(alliance.id);
        }}
      />

      <Dialog
        isOpen={isDialogOpen}
        title={selectedPlayer ? 'Edit Player' : 'Add New Player'}
        onClose={handleFormCancel}
      >
        <PlayerForm
          player={selectedPlayer}
          kingdomId={kingdomIdNumber}
          allianceId={alliance ? String(alliance.id) : ''}
          alliances={kingdomAlliances}
          onSubmit={handleFormSubmit}
          onCancel={handleFormCancel}
        />
      </Dialog>

      <Dialog isOpen={isExportDialogOpen} title="Export to CSV" onClose={() => setIsExportDialogOpen(false)}>
        <div className={styles.exportDialog}>
          <p className={styles.exportHint}>Choose which columns to include:</p>
          <div className={styles.exportColumns}>
            {CSV_COLUMNS.map((column) => (
              <label key={column.key} className={styles.exportColumnOption}>
                <input
                  type="checkbox"
                  checked={selectedColumns[column.key]}
                  onChange={() => toggleExportColumn(column.key)}
                />
                {column.label}
              </label>
            ))}
          </div>
          <div className={styles.exportActions}>
            <button type="button" className={styles.cancelButton} onClick={() => setIsExportDialogOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className={styles.addButton}
              onClick={exportToCSV}
              disabled={!Object.values(selectedColumns).some(Boolean)}
            >
              Export
            </button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
