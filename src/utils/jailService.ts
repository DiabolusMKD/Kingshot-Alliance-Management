'use client';

import { JailEntry } from '@/types';
import { JailTrial } from './jailTrials';
import { supabase } from './supabaseClient';

/** The kingdom's offenders (read straight from Supabase; kingdom_jail is publicly readable). */
export async function getJail(kingdomId: number): Promise<JailEntry[]> {
  const { data, error } = await supabase.from('kingdom_jail').select('*').eq('kingdomId', kingdomId);
  if (error) throw new Error(`Failed to fetch the jail: ${error.message}`);
  return data ?? [];
}

/** Every jail's offenders (each jail holds at most six): for the "Jailed" badges. */
export async function getAllJails(): Promise<JailEntry[]> {
  const { data, error } = await supabase.from('kingdom_jail').select('*');
  if (error) throw new Error(`Failed to fetch the jails: ${error.message}`);
  return data ?? [];
}

/**
 * Kingdoms whose players the kingdom's Jail can hold: its own, plus the kingdom that lost the KvK
 * while a High King from this kingdom rules.
 */
export async function getJailKingdoms(kingdomId: number): Promise<number[]> {
  const res = await fetch(`/api/kingdoms/${kingdomId}/jail`, { cache: 'no-store' });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.status !== 'success') throw new Error(body?.error || `Request failed (HTTP ${res.status})`);
  return (body.data.kingdoms as number[]).map(Number);
}

/** Put a player in a trial, or release it with `playerId: null` (King / High King of the kingdom or god). */
export async function setJailTrial(kingdomId: number, trial: JailTrial, playerId: number | null): Promise<void> {
  const res = await fetch(`/api/kingdoms/${kingdomId}/jail`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trial, playerId }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.status !== 'success') throw new Error(body?.error || `Request failed (HTTP ${res.status})`);
}
