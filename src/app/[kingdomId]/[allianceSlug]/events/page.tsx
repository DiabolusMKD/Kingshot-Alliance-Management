'use client';

import { use } from 'react';
import Link from 'next/link';
import Navigation from '@/components/Navigation';
import Breadcrumbs from '@/components/Breadcrumbs';
import EventsCalendar from '@/components/EventsCalendar';
import styles from './page.module.css';

interface EventsPageProps {
  params: Promise<{ kingdomId: string; allianceSlug: string }>;
}

export default function EventsPage({ params }: EventsPageProps) {
  const { kingdomId, allianceSlug } = use(params);

  return (
    <>
      <Navigation />
      <main className={styles.main}>
        <div className={styles.container}>
          <Breadcrumbs />
          <h1 className={styles.title}>Events</h1>

          <EventsCalendar kingdomId={Number(kingdomId)} allianceBase={`/${kingdomId}/${allianceSlug}`} />

          <h2 className={styles.sectionTitle}>Alliance events</h2>

          <div className={styles.eventsGrid}>
            <Link href={`/${kingdomId}/${allianceSlug}/events/swordland`} className={styles.eventCard}>
              <div className={styles.cardContent}>
                <h2 className={styles.cardTitle}>Swordland</h2>
                <p className={styles.cardDescription}>Manage legions and organize players for Swordland events</p>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icons/events/swordland-showdown.webp" alt="" className={styles.cardIcon} />
            </Link>

            <Link href={`/${kingdomId}/${allianceSlug}/events/tri-alliance`} className={styles.eventCard}>
              <div className={styles.cardContent}>
                <h2 className={styles.cardTitle}>Tri Alliance</h2>
                <p className={styles.cardDescription}>
                  Coordinate alliances and plan strategies for Tri Alliance events
                </p>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icons/events/tri-alliance-clash.webp" alt="" className={styles.cardIcon} />
            </Link>
          </div>
        </div>
      </main>
    </>
  );
}
