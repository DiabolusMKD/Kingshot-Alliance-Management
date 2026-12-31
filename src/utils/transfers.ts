/**
 * Transfers: an alliance's leadership (Leader key) lists players of other kingdoms it wants to
 * bring in and submits them; the Transfer Manager (the kingdom's King) approves or rejects them.
 * Tables: transfer_candidate, kingdom_transfer_settings, alliance_transfer_settings
 * Read and written only through /api/transfers/... (service role).
 */

/** draft: only on the alliance's list; submitted: waiting for the Transfer Manager */
export type TransferStatus = 'draft' | 'submitted' | 'approved' | 'rejected';
/**
 * ordinary: within the Transfer Cap; special: a Special Transfer Pass (above the cap, at most
 * MAX_SPECIAL_PASSES per transfer); ffa: Free for all (no Transfer Cap, no Special Pass)
 */
export type TransferPass = 'ordinary' | 'special' | 'ffa';

export const TRANSFER_STATUSES: TransferStatus[] = ['draft', 'submitted', 'approved', 'rejected'];
export const TRANSFER_PASSES: TransferPass[] = ['ordinary', 'special', 'ffa'];

/** Special Transfer Passes a kingdom can approve per transfer */
export const MAX_SPECIAL_PASSES = 2;

export const STATUS_LABELS: Record<TransferStatus, string> = {
  draft: 'Not submitted',
  submitted: 'Waiting for approval',
  approved: 'Approved',
  rejected: 'Rejected',
};

export const PASS_LABELS: Record<TransferPass, string> = {
  ordinary: 'Ordinary',
  special: 'Special Transfer Pass',
  ffa: 'FFA (Free for all)',
};

/** Status shown for an FFA player once submitted (they're not approved: tracking only) */
export const FFA_STATUS_LABEL = 'FFA · tracking only';
export const FFA_STATUS_TEXT =
  'FFA (Free for all): transfers on their own with the required Transfer Passes; listed for tracking only';

/** Short labels for the tables */
export const PASS_SHORT_LABELS: Record<TransferPass, string> = {
  ordinary: 'Ordinary',
  special: 'Special Pass',
  ffa: 'FFA',
};

export const STATUS_SHORT_LABELS: Record<TransferStatus, string> = {
  draft: 'Not submitted',
  submitted: 'Waiting',
  approved: 'Approved',
  rejected: 'Rejected',
};

export interface TransferCandidate {
  id: number;
  /** The alliance that wants the player */
  allianceId: number;
  /** The alliance's kingdom (where the player would transfer to) */
  kingdomId: number;
  /** In-game player id */
  playerId: string;
  name: string;
  profilePhoto: string | null;
  levelImage: string | null;
  level: number | null;
  /** Power from the game: the transfer points compared with the Transfer Cap */
  power: number | null;
  /** Typed in; null when unknown */
  mysticTrialScore: number | null;
  currentKingdomId: number | null;
  currentAllianceTag: string | null;
  currentAllianceName: string | null;
  /** Transfer Passes the player needs; null = not filled in */
  passesNeeded: number | null;
  /** Yes / No checks; null = not filled in */
  hasEnoughPasses: boolean | null;
  playerConfirmed: boolean | null;
  writtenInvite: boolean | null;
  passType: TransferPass;
  /** Picked for the next submit (Add to transfer) */
  selected: boolean;
  status: TransferStatus;
  /** The transfer (kingshot.net's transfer number) it was submitted for */
  transferNumber: number | null;
  submittedAt: string | null;
  decidedAt: string | null;
  created_at: string;
  updated_at: string;
}

/** Player data from the game (fetchPlayerFromKingshot), as sent to add / refresh a candidate */
export interface TransferPlayerData {
  playerId: string;
  name: string;
  profilePhoto?: string | null;
  levelImage?: string | null;
  level?: number | null;
  power?: number | null;
  kingdom?: number | null;
  alliance?: { tag: string; name: string } | null;
}

/**
 * How a player stands against a cap: within it, over it with a Special Pass, over it without,
 * or FFA (Free for all: the cap doesn't apply)
 */
export type CapState = 'none' | 'within' | 'special' | 'over' | 'ffa';

export function capState(candidate: Pick<TransferCandidate, 'power' | 'passType'>, cap: number | null): CapState {
  if (candidate.passType === 'ffa') return 'ffa';
  if (cap == null || candidate.power == null) return 'none';
  if (candidate.power <= cap) return 'within';
  return candidate.passType === 'special' ? 'special' : 'over';
}

export const CAP_STATE_TEXT: Record<CapState, string> = {
  none: '',
  within: 'Within the Transfer Cap',
  special: 'Over the Transfer Cap: needs a Special Transfer Pass',
  over: 'Over the Transfer Cap: mark Special Transfer Pass, or they can’t transfer',
  ffa: 'FFA (Free for all): the Transfer Cap doesn’t apply; they transfer on their own',
};

/** Parses a cap typed in ('' or 0 = no cap) */
export function parseCap(value: unknown): number | null | undefined {
  if (value == null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return n === 0 ? null : Math.round(n);
}

export interface AllianceTransfersData {
  candidates: TransferCandidate[];
  /** The Transfer Manager's cap for the kingdom */
  kingdomCap: number | null;
  /** Leadership's own cap (colours only) */
  internalCap: number | null;
  /** The running or next transfer (kingshot.net), null when unknown */
  transferNumber: number | null;
  /** Special Transfer Passes the kingdom already approved for that transfer */
  specialApproved: number;
}

export interface KingdomTransfersData {
  candidates: (TransferCandidate & { allianceTag: string; allianceName: string })[];
  transferCap: number | null;
  /** The transfer shown */
  transferNumber: number | null;
  /** The running or next transfer (kingshot.net) */
  currentTransferNumber: number | null;
  /** Transfers with submissions, newest first */
  transferNumbers: number[];
  specialApproved: number;
}

/** The Yes / No checks of a transfer player, in the order they're shown */
export const TRANSFER_CHECKS = [
  { key: 'hasEnoughPasses', label: 'Has enough Transfer Passes', short: 'Enough passes' },
  { key: 'playerConfirmed', label: 'Player confirmed', short: 'Confirmed' },
  { key: 'writtenInvite', label: 'Written invite', short: 'Invite' },
] as const;

export type TransferCheckKey = (typeof TRANSFER_CHECKS)[number]['key'];

/** Passes needed and the checks, as the add / edit form sends them */
export type TransferDetailsFields = Partial<Pick<TransferCandidate, 'passesNeeded' | TransferCheckKey>>;

// ---------------- CLIENT ----------------

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    cache: 'no-store',
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || body?.status !== 'success') throw new Error(body?.error ?? `HTTP ${response.status}`);
  return body.data as T;
}

const json = (method: string, data: unknown): RequestInit => ({ method, body: JSON.stringify(data) });

const allianceUrl = (allianceId: number | string) => `/api/transfers/alliance/${allianceId}`;
const kingdomUrl = (kingdomId: number | string) => `/api/transfers/kingdom/${kingdomId}`;

export const getAllianceTransfers = (allianceId: number | string) =>
  call<AllianceTransfersData>(allianceUrl(allianceId));

export const addTransferCandidate = (
  allianceId: number | string,
  player: TransferPlayerData,
  extra: { mysticTrialScore: number | null; passType: TransferPass } & TransferDetailsFields
) => call<TransferCandidate>(allianceUrl(allianceId), json('POST', { player, ...extra }));

export const setInternalCap = (allianceId: number | string, internalCap: number | null) =>
  call<{ internalCap: number | null }>(allianceUrl(allianceId), json('PUT', { internalCap }));

export interface CandidateChanges {
  selected?: boolean;
  passType?: TransferPass;
  mysticTrialScore?: number | null;
  passesNeeded?: number | null;
  hasEnoughPasses?: boolean | null;
  playerConfirmed?: boolean | null;
  writtenInvite?: boolean | null;
  /** Back to the alliance's list (not submitted) */
  withdraw?: boolean;
  /** Fresh data from the game */
  player?: TransferPlayerData;
}

export const updateTransferCandidate = (allianceId: number | string, id: number, changes: CandidateChanges) =>
  call<TransferCandidate>(`${allianceUrl(allianceId)}/${id}`, json('PATCH', changes));

export const deleteTransferCandidate = (allianceId: number | string, id: number) =>
  call<null>(`${allianceUrl(allianceId)}/${id}`, { method: 'DELETE' });

export const submitTransfers = (allianceId: number | string) =>
  call<{ submitted: number }>(`${allianceUrl(allianceId)}/submit`, { method: 'POST' });

export const getKingdomTransfers = (kingdomId: number | string, transfer?: number) =>
  call<KingdomTransfersData>(`${kingdomUrl(kingdomId)}${transfer ? `?transfer=${transfer}` : ''}`);

export const setTransferCap = (kingdomId: number | string, transferCap: number | null) =>
  call<{ transferCap: number | null }>(kingdomUrl(kingdomId), json('PUT', { transferCap }));

export const decideTransfer = (
  kingdomId: number | string,
  id: number,
  changes: { status?: 'approved' | 'rejected' | 'submitted'; passType?: TransferPass }
) => call<TransferCandidate>(`${kingdomUrl(kingdomId)}/${id}`, json('PATCH', changes));
