// The parts of cloud record sync that need no Firebase: which lists sync and how a cloud copy
// and this device's copy are merged. Kept apart so they can be tested on their own.
import type { BusinessType } from '../i18n/translations';
import { isSampleCredit, isSampleStaff } from './sampleData';

export type Kind = 'sales' | 'credit' | 'expenses' | 'staff';

export interface KindConfig {
  collection: string;
  storageKey: (biz: string) => string;
  /** The terit:* event the app fires when it saves this list. */
  event: string;
  /** Sales and debts are never deleted from the cloud (the rules refuse it). */
  deletable: boolean;
  /** Sales may not be changed once written (the rules refuse it). */
  immutable: boolean;
  /** Fields kept on this device only. */
  localOnly: string[];
  sortKey: (r: any) => string;
}

export const KINDS: Record<Kind, KindConfig> = {
  sales: {
    collection: 'sales_records',
    storageKey: (b) => `terit_sales_${b}`,
    event: 'terit:sales',
    deletable: false,
    immutable: true,
    localOnly: [],
    sortKey: (r) => String(r.createdAt || ''),
  },
  credit: {
    collection: 'credit_records',
    storageKey: (b) => `terit_credit_records_${b}`,
    event: 'terit:credit-records',
    deletable: false,
    immutable: false,
    localOnly: [],
    sortKey: (r) => String(r.createdAt || ''),
  },
  expenses: {
    collection: 'expenses',
    storageKey: (b) => `terit_expenses_${b}`,
    event: 'terit:expenses',
    deletable: true,
    immutable: false,
    localOnly: ['receiptPhoto'],
    sortKey: (r) => `${r.date || ''}|${r.id || ''}`,
  },
  staff: {
    collection: 'staff_members',
    storageKey: (b) => `terit_staff_${b}`,
    event: 'terit:staff',
    deletable: true,
    immutable: false,
    localOnly: [],
    sortKey: () => '', // not sorted: the roster keeps the order the owner made it
  },
};

export const BUSINESS_TYPES: BusinessType[] = ['shop', 'building', 'minimarket', 'pharmacy', 'supermarket', 'store', 'other'];

export const MAX_LOCAL = 5000;

/**
 * Made-up debts and staff that earlier versions saved on the device. The app hides them on load;
 * they are never sent to the cloud, and a copy already there is not brought back.
 */
export const isSample = (kind: Kind, r: any): boolean =>
  (kind === 'credit' && isSampleCredit(r)) || (kind === 'staff' && isSampleStaff(r));

/** Firestore document id: account, business type and record id (only safe characters). */
export const cloudDocId = (uid: string, biz: string, recordId: string) =>
  `${uid}_${biz}_${String(recordId).replace(/[^a-zA-Z0-9_-]/g, '-')}`.slice(0, 128);

/** A record as stored in the cloud: no undefined values, no device-only fields. */
export function toCloudData(kind: Kind, record: Record<string, unknown>): Record<string, unknown> {
  const copy: Record<string, unknown> = JSON.parse(JSON.stringify(record ?? {}));
  for (const f of KINDS[kind].localOnly) delete copy[f];
  delete copy.userId;
  return copy;
}

export const stable = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((v as any)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
};
export const same = (kind: Kind, a: any, b: any) => stable(toCloudData(kind, a)) === stable(toCloudData(kind, b));

/**
 * Merge the cloud's records with this device's. Pure, so it can be tested on its own.
 * - Records in the cloud win (Firestore's copy already includes this device's unsent writes).
 * - A local record the cloud has never had is kept and returned in `upload`.
 * - A local record the cloud had before but no longer has was deleted on another device: it is
 *   dropped, but only when the cloud copy came from the server, never from an offline cache.
 */
export function mergeRecords(
  kind: Kind,
  local: any[],
  cloud: Map<string, any>,
  seen: Set<string>,
  fromServer: boolean,
  changedHere: Set<string> = new Set()
): { merged: any[]; upload: any[] } {
  const cfg = KINDS[kind];
  const localById = new Map(local.map((r) => [String(r.id), r]));
  const merged: any[] = [];
  const upload: any[] = [];
  const done = new Set<string>();
  for (const r of local) {
    const id = String(r.id);
    if (done.has(id)) continue;
    done.add(id);
    const c = cloud.get(id);
    if (c && changedHere.has(id) && !cfg.immutable && !same(kind, c, r)) {
      // Changed on this device before the cloud answered: this device's change is newer.
      merged.push(r);
      upload.push(r);
    } else if (c) {
      // Keep fields that never leave this device (an expense's receipt photo).
      const keep: Record<string, unknown> = {};
      for (const f of cfg.localOnly) if (r[f] !== undefined) keep[f] = r[f];
      merged.push({ ...c, ...keep });
    } else if (seen.has(id) && fromServer && cfg.deletable) {
      // deleted on another device
    } else if (seen.has(id) && !fromServer) {
      merged.push(r); // offline: keep it until the server answers
    } else {
      merged.push(r);
      upload.push(r);
    }
  }
  for (const [id, c] of cloud) if (!localById.has(id)) merged.push(c);
  if (kind !== 'staff') {
    merged.sort((a, b) => (cfg.sortKey(a) < cfg.sortKey(b) ? 1 : cfg.sortKey(a) > cfg.sortKey(b) ? -1 : 0));
  }
  return { merged: merged.slice(0, MAX_LOCAL), upload };
}

