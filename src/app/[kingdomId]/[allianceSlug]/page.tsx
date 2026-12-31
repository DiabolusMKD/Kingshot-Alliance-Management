'use client';

import { use, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import Navigation from '@/components/Navigation';
import Breadcrumbs from '@/components/Breadcrumbs';
import Dialog from '@/components/Dialog';
import AllianceForm from '@/components/AllianceForm';
import AddAllianceForm from '@/components/AddAllianceForm';
import PlayerForm, { PlayerFormSubmitMeta } from '@/components/PlayerForm';
import { describeSavedPlayer } from '@/utils/playerFeedback';
import { useToast } from '@/components/Toast';
import { usePlayersUpdater } from '@/components/usePlayersUpdater';
import PlayerCard from '@/components/PlayerCard';
import { getPlayerHref } from '@/utils/playerLinks';
import { Alliance, Player } from '@/types';
import type { AllianceImportResult } from '@/utils/allianceImport';
import { getAlliancesByKingdomId, updateAlliance } from '@/utils/allianceService';
import { createPlayer, getPlayers, updatePlayer } from '@/utils/playerService';
import { findAllianceBySlug } from '@/utils/allianceSlug';
import { DEFAULT_ALLIANCE_IMAGE_URL, MAX_ALLIANCE_PLAYERS } from '@/utils/constants';
import { ALLIANCE_RANKS, compareByRankThenPower } from '@/utils/allianceRank';
import { formatTimeAgo, formatTimeUntil, getNextGameSync } from '@/utils/gameSync';
import { formatCompactPower } from '@/utils/formatNumbers';
import styles from './page.module.css';
import { useCanEdit, useCanLead } from '@/components/EditMode';
import DiscordSettingsButton from '@/components/DiscordSettingsButton';
import LeaderLinkButton from '@/components/LeaderLinkButton';

// Two full rows at the widest layout (4 columns). Smaller breakpoints show fewer
// (6 / 4) by hiding the extra cards in CSS, see .playersGrid in page.module.css.
const PLAYERS_PREVIEW_LIMIT = 8;

// Highest in-game rank first (Leader, R4 ... R1), then strongest
const sortByRankThenPower = (players: Player[]) => [...players].sort(compareByRankThenPower);

interface AlliancePageProps {
  params: Promise<{ kingdomId: string; allianceSlug: string }>;
}

export default function AlliancePage({ params }: AlliancePageProps) {
  const { kingdomId, allianceSlug } = use(params);
  const kingdomIdNumber = Number(kingdomId);

  const toast = useToast();
  const canEdit = useCanEdit();
  const [alliance, setAlliance] = useState<Alliance | null | undefined>(undefined);
  // The alliance's Leader (Leader link) or god: sets the alliance's Discord channel
  const canLead = useCanLead(alliance?.id);
  const [kingdomAlliances, setKingdomAlliances] = useState<Alliance[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  // Avoids flashing the "no players" message before the first load finishes
  const [hasLoadedPlayers, setHasLoadedPlayers] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [isAddPlayerDialogOpen, setIsAddPlayerDialogOpen] = useState(false);
  // Update Alliance (MightPulse): dialog + whether it's still running
  const [isGameSyncOpen, setIsGameSyncOpen] = useState(false);
  const [isGameSyncing, setIsGameSyncing] = useState(false);

  useEffect(() => {
    let isMounted = true;

    getAlliancesByKingdomId(kingdomIdNumber)
      .then((alliances) => {
        if (!isMounted) return;
        setKingdomAlliances(alliances);
        setAlliance(findAllianceBySlug(alliances, allianceSlug) || null);
      })
      .catch((error) => {
        console.error('Failed to load alliance:', error);
        if (isMounted) setAlliance(null);
      });

    return () => {
      isMounted = false;
    };
  }, [kingdomId, allianceSlug]);

  const loadPlayers = (allianceId: number) => getPlayers(allianceId, kingdomIdNumber).then(sortByRankThenPower);

  useEffect(() => {
    if (!alliance) return;

    let isMounted = true;

    getPlayers(alliance.id, kingdomIdNumber)
      .then((allPlayers) => {
        if (isMounted) setPlayers(sortByRankThenPower(allPlayers));
      })
      .catch((error) => {
        console.error('Failed to load players:', error);
      })
      .finally(() => {
        if (isMounted) setHasLoadedPlayers(true);
      });

    return () => {
      isMounted = false;
    };
  }, [alliance, kingdomIdNumber]);

  const openEditDialog = () => setIsEditDialogOpen(true);
  const closeEditDialog = () => setIsEditDialogOpen(false);

  const handleUpdateAlliance = async (allianceData: Omit<Alliance, 'id' | 'created_at'>) => {
    if (!alliance) return;
    const updated = await updateAlliance(alliance.id, allianceData);
    setAlliance(updated);
    closeEditDialog();
  };

  const {
    startUpdate,
    isUpdating,
    dialog: updatePlayersDialog,
  } = usePlayersUpdater({
    kingdomId: kingdomIdNumber,
    kingdomAlliances,
    onFinished: async () => {
      if (alliance) setPlayers(await loadPlayers(alliance.id));
    },
  });

  const closeAddPlayerDialog = () => setIsAddPlayerDialogOpen(false);

  // Update Players right after an Update Alliance that added players (once the new list is rendered)
  const updatePlayersNext = useRef(false);
  useEffect(() => {
    if (!updatePlayersNext.current || isUpdating || players.length === 0) return;
    updatePlayersNext.current = false;
    startUpdate(players);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [players]);

  // The alliance (rank, leader, last update) and its players were refreshed from the game
  const handleGameSynced = async (result: AllianceImportResult) => {
    if (!alliance) return;
    const alliances = await getAlliancesByKingdomId(kingdomIdNumber);
    setKingdomAlliances(alliances);
    const refreshed = alliances.find((a) => a.id === alliance.id);
    if (refreshed) setAlliance(refreshed);
    // New players: their photos and levels come from Update Players, which starts right away
    if (result.added > 0) {
      updatePlayersNext.current = true;
      setIsGameSyncOpen(false);
      toast.success(
        `${result.added} player${result.added === 1 ? '' : 's'} added · ${result.updated} updated` +
          (result.removed.length > 0 ? ` · ${result.removed.length} removed` : '') +
          '. Updating players...'
      );
    }
    setPlayers(await loadPlayers(alliance.id));
  };

  const handleAddPlayer = async (
    formData: Omit<Player, 'id' | 'created_at' | 'updated_at'>,
    existingPlayerId?: string,
    meta?: PlayerFormSubmitMeta
  ) => {
    if (!alliance) return;
    const createdAlliance = meta?.createdAlliance;
    if (createdAlliance) setKingdomAlliances((prev) => [...prev, createdAlliance]);
    try {
      if (existingPlayerId) {
        // Player already exists under another alliance/kingdom: move that row here
        // instead of inserting a duplicate (playerId is unique)
        await updatePlayer(existingPlayerId, formData);
      } else {
        await createPlayer(formData);
      }
      closeAddPlayerDialog();
      toast.success(describeSavedPlayer('Added', formData, kingdomAlliances, createdAlliance));
      setPlayers(await loadPlayers(alliance.id));
    } catch (error) {
      console.error('Failed to add player:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to add player');
    }
  };

  if (alliance === undefined) {
    return (
      <>
        <Navigation />
        <main className={styles.main}>
          <div className={styles.container}>
            <Breadcrumbs />
            <p>Loading alliance...</p>
          </div>
        </main>
      </>
    );
  }

  if (alliance === null) {
    return (
      <>
        <Navigation />
        <main className={styles.main}>
          <div className={styles.container}>
            <Breadcrumbs />
            <div className={styles.content}>
              <p className={styles.description}>Alliance not found.</p>
            </div>
          </div>
        </main>
      </>
    );
  }

  const previewPlayers = players.slice(0, PLAYERS_PREVIEW_LIMIT);

  // Game info (saved by Add / Update Alliance) + totals of the alliance's players
  const leader =
    (alliance.leaderPlayerId != null
      ? players.find((p) => String(p.playerId) === String(alliance.leaderPlayerId))
      : undefined) ?? players.find((p) => p.allianceRank === 'Leader');
  // MightPulse usage is limited: one Update Alliance per cooldown
  const nextGameSync = getNextGameSync(alliance.gameSyncedAt);
  const gameSyncTitle = nextGameSync
    ? `Updated from the game ${formatTimeAgo(alliance.gameSyncedAt!)}; available again ${formatTimeUntil(nextGameSync)}`
    : 'Pull the alliance and all its players from the game (one request)';
  const updateAllianceButton = (
    <button
      type="button"
      className={styles.updatePlayersButton}
      onClick={() => setIsGameSyncOpen(true)}
      disabled={!!nextGameSync || isGameSyncing || isUpdating}
      title={gameSyncTitle}
    >
      {isGameSyncing ? 'Updating...' : 'Update Alliance'}
    </button>
  );
  const totalPower = players.reduce((sum, p) => sum + (Number(p.power) || 0), 0);
  const rankCounts = ALLIANCE_RANKS.map((rank) => ({
    rank,
    count: players.filter((p) => p.allianceRank === rank).length,
  })).filter((r) => r.count > 0);

  return (
    <>
      <Navigation />
      <main className={styles.main}>
        <div className={styles.container}>
          <Breadcrumbs />
          <div className={styles.content}>
            {alliance.allianceImageUrl ? (
              <Image
                src={alliance.allianceImageUrl}
                alt={alliance.name}
                className={styles.image}
                width={300}
                height={100}
              />
            ) : (
              <Image
                src={DEFAULT_ALLIANCE_IMAGE_URL}
                alt=""
                className={styles.defaultEmblem}
                width={454}
                height={350}
                priority
              />
            )}
            <h1 className={styles.title}>
              Welcome to [{alliance.nameTag}]{alliance.name}
            </h1>
            {alliance.description && <p className={styles.description}>{alliance.description}</p>}
            {hasLoadedPlayers && (
              <dl className={styles.allianceInfo}>
                {alliance.powerRank != null && (
                  <div className={styles.infoItem}>
                    <dt>Power rank</dt>
                    <dd>
                      #{alliance.powerRank} in Kingdom {alliance.kingdomId}
                    </dd>
                  </div>
                )}
                <div className={styles.infoItem}>
                  <dt>Leader</dt>
                  <dd>
                    {leader ? (
                      <Link href={getPlayerHref(leader)} className={styles.infoLink}>
                        {leader.name}
                      </Link>
                    ) : (
                      <span className={styles.infoMuted} title="Use Update Alliance to load it from the game">
                        Unknown
                      </span>
                    )}
                  </dd>
                </div>
                <div className={styles.infoItem}>
                  <dt>Total power</dt>
                  <dd title={totalPower.toLocaleString('en-US')}>{formatCompactPower(totalPower)}</dd>
                </div>
                <div className={styles.infoItem}>
                  <dt>Members</dt>
                  <dd>
                    {players.length}/{MAX_ALLIANCE_PLAYERS}
                  </dd>
                </div>
                {rankCounts.length > 0 && (
                  <>
                    {/* Ranks start a row of their own */}
                    <div className={styles.rowBreak} aria-hidden="true" />
                    <div className={styles.infoItem}>
                      <dt>Ranks</dt>
                      <dd>
                        <ul className={styles.rankList}>
                          {rankCounts.map(({ rank, count }) => (
                            <li key={rank}>
                              <span className={styles.rankName}>{rank}</span>
                              <span>{count}</span>
                            </li>
                          ))}
                        </ul>
                      </dd>
                    </div>
                  </>
                )}
              </dl>
            )}
            <p className={styles.syncNote}>
              {alliance.gameSyncedAt
                ? `Updated from the game ${formatTimeAgo(alliance.gameSyncedAt)}`
                : 'Not updated from the game yet'}
              {nextGameSync && ` · Update Alliance available again ${formatTimeUntil(nextGameSync)}`}
            </p>
            <div className={styles.ctas}>
              {canEdit && (
                <button className={styles.ctaButton} onClick={openEditDialog}>
                  Edit
                </button>
              )}
              <Link href={`/${kingdomId}/${allianceSlug}/events`} className={styles.ctaButton}>
                Events
              </Link>
              <Link href={`/${kingdomId}/${allianceSlug}/gift-codes`} className={styles.ctaButton}>
                Redeem Gift Codes
              </Link>
              {canLead && (
                <Link href={`/${kingdomId}/${allianceSlug}/transfers`} className={styles.ctaButton}>
                  Transfers
                </Link>
              )}
              {canLead && (
                <DiscordSettingsButton
                  target={{ allianceId: alliance.id }}
                  label={`[${alliance.nameTag}]${alliance.name}`}
                  className={styles.ctaButton}
                />
              )}
              {canEdit && (
                <LeaderLinkButton
                  allianceId={alliance.id}
                  path={`/${kingdomId}/${allianceSlug}`}
                  label={`[${alliance.nameTag}]${alliance.name}`}
                  className={styles.ctaButton}
                />
              )}
            </div>
          </div>

          {hasLoadedPlayers && previewPlayers.length === 0 && (
            <div className={styles.playersSection}>
              <div className={styles.emptyPlayers}>
                <p className={styles.emptyPlayersText}>No players added to this alliance yet.</p>
                {canEdit && (
                  <div className={styles.headerButtons}>
                    {updateAllianceButton}
                    <button className={styles.ctaButton} onClick={() => setIsAddPlayerDialogOpen(true)}>
                      + Add Player
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {previewPlayers.length > 0 && (
            <div className={styles.playersSection}>
              <div className={styles.playersSectionHeader}>
                <h2 className={styles.playersSectionTitle}>
                  Players{' '}
                  <span
                    className={`${styles.playersCount} ${players.length >= MAX_ALLIANCE_PLAYERS ? styles.playersCountFull : ''}`}
                    title={`${players.length} of ${MAX_ALLIANCE_PLAYERS} alliance slots used`}
                  >
                    ({players.length}/{MAX_ALLIANCE_PLAYERS})
                  </span>
                </h2>
                {canEdit && (
                  <div className={styles.headerButtons}>
                    {updateAllianceButton}
                    <button
                      type="button"
                      className={styles.updatePlayersButton}
                      onClick={() => startUpdate(players)}
                      disabled={isUpdating || isGameSyncing}
                      title={`Refresh all ${players.length} player(s) from the game, one by one`}
                    >
                      {isUpdating ? 'Updating...' : 'Update Players'}
                    </button>
                  </div>
                )}
              </div>
              <div className={styles.playersGrid}>
                {previewPlayers.map((player) => (
                  <PlayerCard key={player.id} player={player} readOnly href={getPlayerHref(player)} />
                ))}
                {players.length < PLAYERS_PREVIEW_LIMIT && canEdit && (
                  <button type="button" className={styles.addPlayerCard} onClick={() => setIsAddPlayerDialogOpen(true)}>
                    <span className={styles.addPlayerIcon} aria-hidden="true">
                      +
                    </span>
                    Add New Player
                  </button>
                )}
              </div>
              <Link href={`/${kingdomId}/${allianceSlug}/players`} className={styles.viewAllButton}>
                View All
              </Link>
            </div>
          )}
        </div>
      </main>

      <Dialog
        isOpen={isGameSyncOpen}
        title="Update Alliance"
        onClose={() => setIsGameSyncOpen(false)}
        closeDisabled={isGameSyncing}
      >
        {isGameSyncOpen && (
          <AddAllianceForm
            kingdomId={kingdomIdNumber}
            updateTag={alliance.nameTag}
            onBusyChange={setIsGameSyncing}
            onImported={handleGameSynced}
            onCancel={() => setIsGameSyncOpen(false)}
          />
        )}
      </Dialog>

      <Dialog isOpen={isEditDialogOpen} title="Edit Alliance" onClose={closeEditDialog}>
        <AllianceForm
          key={alliance.id}
          kingdomId={kingdomIdNumber}
          alliance={alliance}
          onSubmit={handleUpdateAlliance}
          onCancel={closeEditDialog}
        />
      </Dialog>

      {updatePlayersDialog}

      <Dialog isOpen={isAddPlayerDialogOpen} title="Add New Player" onClose={closeAddPlayerDialog}>
        {isAddPlayerDialogOpen && (
          <PlayerForm
            kingdomId={kingdomIdNumber}
            allianceId={String(alliance.id)}
            alliances={kingdomAlliances}
            onSubmit={handleAddPlayer}
            onCancel={closeAddPlayerDialog}
          />
        )}
      </Dialog>
    </>
  );
}
