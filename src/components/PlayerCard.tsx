'use client';

import Link from 'next/link';
import { Player } from '@/types';
import ZoomableImage from './ZoomableImage';
import JailedBadge from './JailedBadge';
import styles from './PlayerCard.module.css';
import { formatNumbers } from '@/utils/formatNumbers';
import { isImageUrl, truncateLevelLabel } from '@/utils/isImageUrl';

interface PlayerCardProps {
  player: Player;
  /** Kept for callers; cards have no actions (edit from the player page) */
  readOnly?: boolean;
  allianceLabel?: string;
  /** Makes the whole card a link to the player page */
  href?: string;
}

export default function PlayerCard({ player, allianceLabel, href }: PlayerCardProps) {
  const content = (
    <>
      <div className={styles.cardHeader}>
        <JailedBadge player={player} />
        {player.profilePhoto && (
          <ZoomableImage
            src={player.profilePhoto}
            alt={player.name}
            className={styles.playerPhoto}
            width={64}
            height={64}
          />
        )}
        <div className={styles.headerInfo}>
          <h3 className={styles.name}>{player.name}</h3>
          <p className={styles.alias}>{player.aliasName}</p>
          <p className={styles.playerId}>ID: {player.playerId}</p>
        </div>
      </div>

      <div className={styles.cardBody}>
        {player.kingdomId && (
          <div className={styles.stat}>
            <span className={styles.label}>Kingdom</span>
            <span className={styles.value}>{player.kingdomId}</span>
          </div>
        )}
        {allianceLabel && (
          <div className={styles.stat}>
            <span className={styles.label}>Alliance</span>
            <span className={styles.value}>{allianceLabel}</span>
          </div>
        )}
        {player.allianceId && player.allianceRank && (
          <div className={styles.stat}>
            <span className={styles.label}>Rank</span>
            <span className={styles.value}>{player.allianceRank}</span>
          </div>
        )}
        <div className={styles.stat}>
          <span className={styles.label}>Power</span>
          <span className={styles.value}>{formatNumbers(player.power)}</span>
        </div>
        {/* Always shown: no kill count yet counts as 0 */}
        <div className={styles.stat}>
          <span className={styles.label}>Kills</span>
          <span className={styles.value}>{formatNumbers(player.kills ?? 0)}</span>
        </div>
        {player.levelImage && (
          <div className={styles.stat}>
            <span className={styles.label}>Level</span>
            <div className={styles.levelImage} title="Level">
              {isImageUrl(player.levelImage) ? (
                <ZoomableImage src={player.levelImage} alt={`${player.name} level`} width={48} height={48} />
              ) : (
                <span>{truncateLevelLabel(player.levelImage)}</span>
              )}
            </div>
          </div>
        )}
      </div>

    </>
  );

  return href ? (
    <Link href={href} className={`${styles.card} ${styles.cardLink}`} aria-label={`Open ${player.name}`}>
      {content}
    </Link>
  ) : (
    <div className={styles.card}>{content}</div>
  );
}
