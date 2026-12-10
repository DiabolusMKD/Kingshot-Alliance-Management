'use client';

import type { NoShowRecord } from '@/utils/seasonService';
import styles from './NoShowBadge.module.css';

/** Row highlight for a player who missed matches this season (assigned but scored 0) */
export const noShowRowClass = styles.row;

/** "no-show 4/10" next to the player's name: missed 4 of the 10 season matches they were assigned in */
export default function NoShowBadge({ record }: { record: NoShowRecord }) {
  return (
    <span
      className={styles.badge}
      title={`Assigned to a building in ${record.matches} of the season's previous matches and scored 0 points in ${record.noShows}`}
    >
      no-show {record.noShows}/{record.matches}
    </span>
  );
}
