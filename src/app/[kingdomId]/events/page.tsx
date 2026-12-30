'use client';

import { use } from 'react';
import Navigation from '@/components/Navigation';
import Breadcrumbs from '@/components/Breadcrumbs';
import EventsCalendar from '@/components/EventsCalendar';
import styles from '../[allianceSlug]/events/page.module.css';

interface KingdomEventsPageProps {
  params: Promise<{ kingdomId: string }>;
}

/** The kingdom's event calendar (the alliance Events page also has Swordland / Tri Alliance) */
export default function KingdomEventsPage({ params }: KingdomEventsPageProps) {
  const { kingdomId } = use(params);

  return (
    <>
      <Navigation />
      <main className={styles.main}>
        <div className={styles.container}>
          <Breadcrumbs />
          <h1 className={styles.title}>Kingdom {kingdomId} Events</h1>
          <EventsCalendar kingdomId={Number(kingdomId)} />
        </div>
      </main>
    </>
  );
}
