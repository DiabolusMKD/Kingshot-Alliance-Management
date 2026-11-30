'use client';

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import Navigation from '@/components/Navigation';
import Breadcrumbs from '@/components/Breadcrumbs';
import Dialog from '@/components/Dialog';
import AddAllianceForm from '@/components/AddAllianceForm';
import KingdomAlliancePicker from '@/components/KingdomAlliancePicker';
import KingdomKvk from '@/components/KingdomKvk';
import AllianceTable from '@/components/AllianceTable';
import AllianceCards from '@/components/AllianceCards';
import PlayersTable from '@/components/PlayersTable';
import PlayerForm, { PlayerFormSubmitMeta } from '@/components/PlayerForm';
import { useToast } from '@/components/Toast';
import { usePlayersUpdater } from '@/components/usePlayersUpdater';
import { Alliance, Player } from '@/types';
import { getAlliancesByKingdomId } from '@/utils/allianceService';
import {
  AllianceStats,
  createPlayer,
  getAllKingdomPlayers,
  getAllianceStats,
  getKingdomPlayers,
  getUnassignedPlayers,
  updatePlayer,
} from '@/utils/playerService';
import { describeSavedPlayer } from '@/utils/playerFeedback';
import { useCanEdit, useCanRule } from '@/components/EditMode';
import KingdomRulers from '@/components/KingdomRulers';
import DiscordSettingsButton from '@/components/DiscordSettingsButton';
import styles from './page.module.css';

interface KingdomPageProps {
  params: Promise<{ kingdomId: string }>;
}

const KINGDOM_PLAYERS_PAGE_SIZE = 100;
// Supabase returns at most 1000 rows per request
const MAX_ROWS_PER_REQUEST = 1000;

type PlayerFormData = Omit<Player, 'id' | 'created_at' | 'updated_at'>;

/** First `count` players of the kingdom (strongest first), in as many requests as needed. */
async function loadTopPlayers(kingdomId: number, count: number) {
  const players: Player[] = [];
  let total = 0;
  for (let offset = 0; offset < count; offset += MAX_ROWS_PER_REQUEST) {
    const page = await getKingdomPlayers(kingdomId, offset, Math.min(MAX_ROWS_PER_REQUEST, count - offset));
    players.push(...page.players);
    total = page.total;
    if (page.players.length === 0) break;
  }
  return { players, total };
}

export default function KingdomPage({ params }: KingdomPageProps) {
  const { kingdomId } = use(params);
  const kingdomIdNumber = Number(kingdomId);
  const canEdit = useCanEdit();
  // King features: this kingdom's King (King link) or god
  const canRule = useCanRule(kingdomIdNumber);
  const [isLoadingAllPlayers, setIsLoadingAllPlayers] = useState(false);

  const [alliances, setAlliances] = useState<Alliance[]>([]);
  const toast = useToast();
  const [allianceStats, setAllianceStats] = useState<Map<string, AllianceStats>>(new Map());
  const [unassignedPlayers, setUnassignedPlayers] = useState<Player[]>([]);
  const [editingPlayer, setEditingPlayer] = useState<Player | null>(null);
  const [isAddPlayerOpen, setIsAddPlayerOpen] = useState(false);
  const [topPlayers, setTopPlayers] = useState<Player[]>([]);
  const [topPlayersTotal, setTopPlayersTotal] = useState(0);
  const [isLoadingMorePlayers, setIsLoadingMorePlayers] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  // Kingdom Alliances: the game's list of the kingdom's alliances, to pick which to add
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [isPickerBusy, setIsPickerBusy] = useState(false);
  const [viewMode, setViewMode] = useState<'table' | 'card'>('table');

  /** `silent` refreshes in place, without swapping the page for the loading text */
  const loadAlliances = async ({ silent = false } = {}) => {
    try {
      if (!silent) setIsLoading(true);
      // Keep however many top players are already shown (at least one page)
      const shownCount = Math.max(KINGDOM_PLAYERS_PAGE_SIZE, topPlayers.length);
      const [result, stats, unassigned, top] = await Promise.all([
        getAlliancesByKingdomId(kingdomIdNumber),
        getAllianceStats(kingdomIdNumber).catch((error) => {
          console.error('Failed to load alliance stats:', error);
          return new Map<string, AllianceStats>();
        }),
        getUnassignedPlayers(kingdomIdNumber).catch((error) => {
          console.error('Failed to load players without alliance:', error);
          return [];
        }),
        loadTopPlayers(kingdomIdNumber, shownCount).catch((error) => {
          console.error('Failed to load kingdom players:', error);
          return { players: [], total: 0 };
        }),
      ]);
      setAlliances(result);
      setAllianceStats(stats);
      setUnassignedPlayers(unassigned);
      setTopPlayers(top.players);
      setTopPlayersTotal(top.total);
    } catch (error) {
      console.error('Failed to load alliances:', error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadAlliances();
  }, [kingdomId]);

  const openCreateDialog = () => {
    setIsDialogOpen(true);
  };

  const closeDialog = () => {
    setIsDialogOpen(false);
  };

  // The alliance + its players were saved from the game: refresh in place (the dialog shows the result)
  const handleAllianceImported = async () => {
    await loadAlliances({ silent: true });
  };

  const getStats = (alliance: Alliance): AllianceStats =>
    allianceStats.get(String(alliance.id)) ?? { power: 0, count: 0 };

  // Strongest alliance first; ties fall back to name
  const sortedAlliances = [...alliances].sort(
    (a, b) => getStats(b).power - getStats(a).power || a.name.localeCompare(b.name)
  );

  // Players who joined an alliance in the game get it created here if the app doesn't have it yet
  const { startUpdate, isUpdating, dialog: updatePlayersDialog } = usePlayersUpdater({
    kingdomId: kingdomIdNumber,
    kingdomAlliances: alliances,
    onFinished: () => loadAlliances({ silent: true }),
  });

  // King: refresh every player of the kingdom in one go, instead of alliance by alliance
  const handleUpdateAllPlayers = async () => {
    setIsLoadingAllPlayers(true);
    try {
      const players = await getAllKingdomPlayers(kingdomIdNumber);
      if (players.length === 0) {
        toast.info('No players in this kingdom yet');
        return;
      }
      startUpdate(players);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to load the kingdom players');
    } finally {
      setIsLoadingAllPlayers(false);
    }
  };

  const handleViewMorePlayers = async () => {
    setIsLoadingMorePlayers(true);
    try {
      const page = await getKingdomPlayers(kingdomIdNumber, topPlayers.length, KINGDOM_PLAYERS_PAGE_SIZE);
      setTopPlayers((prev) => [...prev, ...page.players]);
      setTopPlayersTotal(page.total);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to load more players');
    } finally {
      setIsLoadingMorePlayers(false);
    }
  };

  const closePlayerDialog = () => setEditingPlayer(null);
  const closeAddPlayerDialog = () => setIsAddPlayerOpen(false);

  // Any save can move a player between alliances (or create one), so reload every section
  const handleSavePlayer = async (formData: PlayerFormData, _existingId?: string, meta?: PlayerFormSubmitMeta) => {
    if (!editingPlayer) return;
    try {
      await updatePlayer(editingPlayer.id, formData);
      closePlayerDialog();
      toast.success(describeSavedPlayer('Saved', formData, alliances, meta?.createdAlliance));
      await loadAlliances({ silent: true });
    } catch (error) {
      console.error('Failed to save player:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to save player');
    }
  };

  const handleAddPlayer = async (formData: PlayerFormData, existingPlayerId?: string, meta?: PlayerFormSubmitMeta) => {
    try {
      if (existingPlayerId) {
        // Already in the database (another alliance/kingdom): move that row instead of duplicating it
        await updatePlayer(existingPlayerId, formData);
      } else {
        await createPlayer(formData);
      }
      closeAddPlayerDialog();
      toast.success(describeSavedPlayer('Added', formData, alliances, meta?.createdAlliance));
      await loadAlliances({ silent: true });
    } catch (error) {
      console.error('Failed to add player:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to add player');
    }
  };

  return (
    <>
      <Navigation />
      <main className={styles.main}>
        <div className={styles.container}>
          <Breadcrumbs />
          <div className={styles.header}>
            <h1 className={styles.title}>Welcome to Kingdom {kingdomId}</h1>
            {canRule && (
              <div className={styles.sectionActions}>
                <button
                  type="button"
                  className={styles.sectionButton}
                  onClick={handleUpdateAllPlayers}
                  disabled={isUpdating || isLoadingAllPlayers}
                  title="Refresh every player of the kingdom from the game"
                >
                  {isUpdating || isLoadingAllPlayers ? 'Updating...' : 'Update All Players'}
                </button>
                <Link
                  href={`/${kingdomId}/gift-codes`}
                  className={`${styles.sectionButton} ${isUpdating ? styles.sectionButtonDisabled : ''}`}
                  aria-disabled={isUpdating}
                  onClick={(e) => isUpdating && e.preventDefault()}
                >
                  Redeem Gift Codes
                </Link>
                <Link href={`/${kingdomId}/jail`} className={styles.sectionButton}>
                  Jail
                </Link>
                <DiscordSettingsButton
                  target={{ kingdomId: kingdomIdNumber }}
                  label={`Kingdom ${kingdomId}`}
                  className={styles.sectionButton}
                />
              </div>
            )}
          </div>

          <KingdomRulers kingdomId={kingdomIdNumber} />

          {/* key: a new kingdom starts fresh (history paging, loading state) */}
          <KingdomKvk key={kingdomIdNumber} kingdomId={kingdomIdNumber} />

          <section>
            <div className={styles.sectionHeader}>
              <div>
                <h2 className={styles.sectionTitle}>
                  Alliances{' '}
                  {!isLoading && <span className={styles.sectionCount}>({alliances.length})</span>}
                </h2>
                <p className={styles.sectionHint}>Ranked by total power of their players.</p>
              </div>
              <div className={styles.headerActions}>
                {alliances.length > 0 && (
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
                )}
                {canEdit && (
                  <button
                    className={styles.secondaryButton}
                    onClick={() => setIsPickerOpen(true)}
                    title="List the kingdom's alliances in the game and pick which to add"
                  >
                    Kingdom Alliances
                  </button>
                )}
                {canEdit && (
                  <button className={styles.createButton} onClick={openCreateDialog}>
                    + Add Alliance
                  </button>
                )}
              </div>
            </div>

            {isLoading ? (
              <p>Loading alliances...</p>
            ) : alliances.length === 0 ? (
              <span className={styles.noAlliances}>No alliances</span>
            ) : viewMode === 'table' ? (
              <AllianceTable alliances={sortedAlliances} kingdomId={kingdomIdNumber} getStats={getStats} />
            ) : (
              <AllianceCards alliances={sortedAlliances} kingdomId={kingdomIdNumber} />
            )}
          </section>

          {!isLoading && (
            <section className={styles.unassignedSection}>
              <div className={styles.sectionHeader}>
                <div>
                  <h2 className={styles.sectionTitle}>
                    Top Players{' '}
                    <span className={styles.sectionCount}>
                      ({topPlayers.length < topPlayersTotal ? `${topPlayers.length} of ${topPlayersTotal}` : topPlayersTotal})
                    </span>
                  </h2>
                  <p className={styles.sectionHint}>
                    Kingdom {kingdomId} players across all alliances, strongest first.
                  </p>
                </div>
                {canEdit && (
                  <div className={styles.sectionActions}>
                    <button type="button" className={styles.createButton} onClick={() => setIsAddPlayerOpen(true)}>
                      + Add Player
                    </button>
                  </div>
                )}
              </div>
              <PlayersTable
                players={topPlayers}
                alliances={alliances}
                onEdit={setEditingPlayer}
                showPlayerCount={false}
                showAliasColumn={false}
                showPlayerIdColumn={false}
                showRankColumn={false}
                allianceTagOnly
                emptyMessage="No players in this kingdom yet. Add one to get started!"
              />
              {topPlayers.length < topPlayersTotal && (
                <button
                  type="button"
                  className={styles.viewMoreButton}
                  onClick={handleViewMorePlayers}
                  disabled={isLoadingMorePlayers}
                >
                  {isLoadingMorePlayers
                    ? 'Loading...'
                    : `View more (${Math.min(KINGDOM_PLAYERS_PAGE_SIZE, topPlayersTotal - topPlayers.length)} of ${topPlayersTotal - topPlayers.length} remaining)`}
                </button>
              )}
            </section>
          )}

          {!isLoading && (
            <section className={styles.unassignedSection}>
              <div className={styles.sectionHeader}>
                <div>
                  <h2 className={styles.sectionTitle}>
                    Players Without an Alliance{' '}
                    <span className={styles.sectionCount}>({unassignedPlayers.length})</span>
                  </h2>
                  <p className={styles.sectionHint}>
                    Kingdom {kingdomId} players not assigned to any alliance. Edit a player to assign one.
                  </p>
                </div>
                {unassignedPlayers.length > 0 && canEdit && (
                  <div className={styles.sectionActions}>
                    <button
                      type="button"
                      className={styles.sectionButton}
                      onClick={() => startUpdate(unassignedPlayers)}
                      disabled={isUpdating}
                      title="Refresh from the game; players who joined an alliance are moved there (creating it if needed)"
                    >
                      {isUpdating ? 'Updating...' : 'Update Players'}
                    </button>
                    <Link
                      href={`/${kingdomId}/no-alliance/gift-codes`}
                      className={`${styles.sectionButton} ${isUpdating ? styles.sectionButtonDisabled : ''}`}
                      aria-disabled={isUpdating}
                      onClick={(e) => isUpdating && e.preventDefault()}
                    >
                      Redeem Codes
                    </Link>
                  </div>
                )}
              </div>
              <PlayersTable
                players={unassignedPlayers}
                alliances={alliances}
                onEdit={setEditingPlayer}
                showAllianceColumn={false}
                showPlayerCount={false}
                emptyMessage="Every registered player in this kingdom is in an alliance."
              />
            </section>
          )}
        </div>
      </main>

      {updatePlayersDialog}

      <Dialog isOpen={!!editingPlayer} title="Edit Player" onClose={closePlayerDialog}>
        {editingPlayer && (
          <PlayerForm
            key={editingPlayer.id}
            player={editingPlayer}
            kingdomId={kingdomIdNumber}
            allianceId=""
            alliances={alliances}
            onSubmit={handleSavePlayer}
            onCancel={closePlayerDialog}
          />
        )}
      </Dialog>

      <Dialog isOpen={isAddPlayerOpen} title="Add New Player" onClose={closeAddPlayerDialog}>
        {isAddPlayerOpen && (
          <PlayerForm
            kingdomId={kingdomIdNumber}
            allianceId=""
            alliances={alliances}
            onSubmit={handleAddPlayer}
            onCancel={closeAddPlayerDialog}
          />
        )}
      </Dialog>

      <Dialog
        isOpen={isPickerOpen}
        title={`Kingdom ${kingdomIdNumber} Alliances`}
        onClose={() => setIsPickerOpen(false)}
        closeDisabled={isPickerBusy}
        size="large"
      >
        {isPickerOpen && (
          <KingdomAlliancePicker
            kingdomId={kingdomIdNumber}
            alliances={alliances}
            onBusyChange={setIsPickerBusy}
            onAdded={() => loadAlliances({ silent: true })}
            onClose={() => setIsPickerOpen(false)}
          />
        )}
      </Dialog>

      <Dialog isOpen={isDialogOpen} title="Add Alliance" onClose={closeDialog}>
        {isDialogOpen && (
          <AddAllianceForm
            kingdomId={kingdomIdNumber}
            onImported={handleAllianceImported}
            onCancel={closeDialog}
          />
        )}
      </Dialog>
    </>
  );
}
