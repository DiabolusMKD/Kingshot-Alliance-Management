'use client';

import { use, useEffect, useState } from 'react';
import Navigation from '@/components/Navigation';
import Breadcrumbs from '@/components/Breadcrumbs';
import AllianceTable from '@/components/AllianceTable';
import AllianceCards from '@/components/AllianceCards';
import Dialog from '@/components/Dialog';
import AddAllianceForm from '@/components/AddAllianceForm';
import KingdomAlliancePicker from '@/components/KingdomAlliancePicker';
import { useCanEdit } from '@/components/EditMode';
import { useToast } from '@/components/Toast';
import { Alliance } from '@/types';
import { getAlliancesByKingdomId } from '@/utils/allianceService';
import { AllianceStats, getAllianceStats } from '@/utils/playerService';
// Same look as the kingdom page
import styles from '../page.module.css';

interface KingdomAlliancesPageProps {
  params: Promise<{ kingdomId: string }>;
}

/** Every alliance of the kingdom (the kingdom page only shows the top 10), as a table or as cards. */
export default function KingdomAlliancesPage({ params }: KingdomAlliancesPageProps) {
  const { kingdomId } = use(params);
  const kingdomIdNumber = Number(kingdomId);
  const toast = useToast();
  const canEdit = useCanEdit();

  const [alliances, setAlliances] = useState<Alliance[]>([]);
  const [allianceStats, setAllianceStats] = useState<Map<string, AllianceStats>>(new Map());
  const [isLoading, setIsLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'table' | 'card'>('table');
  const [isAddOpen, setIsAddOpen] = useState(false);
  // Kingdom Alliances: the game's list of the kingdom's alliances, to pick which to add
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [isPickerBusy, setIsPickerBusy] = useState(false);
  // Bumped after adding alliances, to reload the list in place
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey((key) => key + 1);

  useEffect(() => {
    let isMounted = true;
    Promise.all([
      getAlliancesByKingdomId(kingdomIdNumber),
      getAllianceStats(kingdomIdNumber).catch((error) => {
        console.error('Failed to load alliance stats:', error);
        return new Map<string, AllianceStats>();
      }),
    ])
      .then(([result, stats]) => {
        if (!isMounted) return;
        setAlliances(result);
        setAllianceStats(stats);
      })
      .catch((error) => isMounted && toast.error(error instanceof Error ? error.message : 'Failed to load alliances'))
      .finally(() => isMounted && setIsLoading(false));
    return () => {
      isMounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kingdomIdNumber, reloadKey]);

  const getStats = (alliance: Alliance): AllianceStats =>
    allianceStats.get(String(alliance.id)) ?? { power: 0, count: 0 };

  // Strongest alliance first; ties fall back to name (same order as the kingdom page)
  const sortedAlliances = [...alliances].sort(
    (a, b) => getStats(b).power - getStats(a).power || a.name.localeCompare(b.name)
  );

  return (
    <>
      <Navigation />
      <main className={styles.main}>
        <div className={styles.container}>
          <Breadcrumbs />
          <section>
            <div className={styles.sectionHeader}>
              <div>
                <h1 className={styles.sectionTitle}>
                  Kingdom {kingdomId} Alliances{' '}
                  {!isLoading && <span className={styles.sectionCount}>({alliances.length})</span>}
                </h1>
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
                  <button className={styles.createButton} onClick={() => setIsAddOpen(true)}>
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
        </div>
      </main>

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
            onAdded={reload}
            onClose={() => setIsPickerOpen(false)}
          />
        )}
      </Dialog>

      <Dialog isOpen={isAddOpen} title="Add Alliance" onClose={() => setIsAddOpen(false)}>
        {isAddOpen && (
          <AddAllianceForm kingdomId={kingdomIdNumber} onImported={reload} onCancel={() => setIsAddOpen(false)} />
        )}
      </Dialog>
    </>
  );
}
