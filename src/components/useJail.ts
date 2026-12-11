'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { JailEntry } from '@/types';
import { getAllJails } from '@/utils/jailService';
import { JailTrial } from '@/utils/jailTrials';

// One shared copy of every jail for every component on the page (badges in tables, cards...),
// fetched once and refreshed with `invalidateJail` after changes. Every jail at once: while a
// High King rules, a kingdom's players can sit in the High King's kingdom's Jail.

let entries: JailEntry[] | null = null;
let isLoading = false;
const listeners = new Set<() => void>();
let version = 0;
let byPlayer = new Map<string, JailTrial>(); // player.id -> trial

const notify = () => {
  version++;
  listeners.forEach((listener) => listener());
};

const subscribe = (onChange: () => void) => {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
};

const storeAll = (all: JailEntry[]) => {
  entries = all;
  byPlayer = new Map(all.map((e) => [String(e.playerId), e.trial]));
  notify();
};

async function load() {
  if (isLoading) return;
  isLoading = true;
  try {
    storeAll(await getAllJails());
  } catch (error) {
    console.error('Failed to load the jails:', error);
  } finally {
    isLoading = false;
  }
}

/** Refetch the jails (after jailing / releasing someone), updating every badge. */
export async function invalidateJail() {
  entries = null;
  await load();
}

/** Replace a kingdom's jail with entries already loaded (e.g. by the Jail page). */
export function setJailCache(kingdomId: number, kingdomEntries: JailEntry[]) {
  const others = (entries ?? []).filter((e) => Number(e.kingdomId) !== kingdomId);
  storeAll([...others, ...kingdomEntries]);
}

/** The trial a player is serving (in any kingdom's jail), or null. */
export function useJailTrial(player: { id: string | number } | null | undefined): JailTrial | null {
  useSyncExternalStore(
    subscribe,
    () => version,
    () => 0
  );
  const hasPlayer = !!player;

  useEffect(() => {
    if (hasPlayer && entries === null) load();
  }, [hasPlayer]);

  if (!player) return null;
  return byPlayer.get(String(player.id)) ?? null;
}
