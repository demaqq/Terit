// Cloud copies of the records that used to live on one device only: Quick Sale history, the
// credit ledger (customer debts), expenses and the staff roster (with PIN hashes).
//
// The app keeps reading and writing these lists in localStorage as before (salesRecords.ts,
// creditRecords.ts, expenses.ts, staff.ts all announce each save with a terit:* event). This
// module mirrors them to Firestore while an account is signed in:
// - a local save is compared with what the cloud last showed, and only the records that changed
//   are written, one document each, so two devices never overwrite each other's lists;
// - the cloud's live copy is written back to localStorage and announced with
//   terit:cloud-records, so screens on every device show the same records;
// - records made on this device before syncing existed (or while signed out) are uploaded once.
// Firestore's own offline cache queues writes made without internet and sends them later.
//
// Kept on the device: the owner PIN, attendance, the pharmacy quarantine list, receipt photos
// (expense photos are too big for a record and stay on the phone that took them).
import { collection, deleteDoc, doc, onSnapshot, query, setDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import { BUSINESS_TYPES, KINDS, MAX_LOCAL, cloudDocId, isSample, mergeRecords, same, stable, toCloudData, type Kind } from './cloudRecordsCore';

/** A short fingerprint of a record (FNV-1a of its stable JSON), to tell copies apart. */
const fingerprint = (v: unknown): string => {
  const str = stable(v);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(36)}:${str.length}`;
};

function readLocal(kind: Kind, biz: string): any[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(KINDS[kind].storageKey(biz)) || '[]');
    return Array.isArray(parsed) ? parsed.filter((r) => r && typeof r === 'object' && r.id && !isSample(kind, r)) : [];
  } catch {
    return [];
  }
}

const seenKey = (uid: string, kind: Kind, biz: string) => `teritcloud_seen_${uid}_${kind}_${biz}`;
function readSeen(uid: string, kind: Kind, biz: string): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(seenKey(uid, kind, biz)) || '[]');
    return new Set(Array.isArray(v) ? v.map(String) : []);
  } catch {
    return new Set();
  }
}
function writeSeen(uid: string, kind: Kind, biz: string, ids: Set<string>) {
  try {
    localStorage.setItem(seenKey(uid, kind, biz), JSON.stringify([...ids]));
  } catch {}
}

/**
 * Start mirroring this account's records. Returns a function that stops it (sign-out, another
 * account). Errors are reported through onError and never stop the app from working locally.
 */
export function startCloudRecordSync(uid: string, onError: (e: unknown, path: string) => void = () => {}): () => void {
  let stopped = false;
  let applying = false;
  // What the cloud last showed, per kind and business type: record id -> record.
  const lastCloud: Record<Kind, Map<string, Map<string, any>>> = { sales: new Map(), credit: new Map(), expenses: new Map(), staff: new Map() };
  const ready: Record<Kind, boolean> = { sales: false, credit: false, expenses: false, staff: false };
  // Records changed on this device before the cloud's first answer win over that answer. Only
  // real changes count: some screens save their whole list just by opening.
  const changedEarly: Record<Kind, Map<string, Set<string>>> = { sales: new Map(), credit: new Map(), expenses: new Map(), staff: new Map() };
  const removedEarly: Record<Kind, Map<string, Set<string>>> = { sales: new Map(), credit: new Map(), expenses: new Map(), staff: new Map() };
  const baseline: Record<Kind, Map<string, Map<string, string>>> = { sales: new Map(), credit: new Map(), expenses: new Map(), staff: new Map() };
  for (const kind of Object.keys(KINDS) as Kind[]) {
    for (const biz of BUSINESS_TYPES) {
      baseline[kind].set(biz, new Map(readLocal(kind, biz).map((r) => [String(r.id), stable(toCloudData(kind, r))])));
    }
  }

  // Records this device has written whose copy the cloud has not shown back yet. They are kept
  // in localStorage at once, because the app can be closed before Firestore has stored the write
  // in its own offline queue: on the next start, the cloud's older copy must not replace them,
  // and they are sent again.
  const unconfirmedKey = `teritcloud_unconfirmed_${uid}`;
  const unconfirmed: Record<string, Record<string, Record<string, string>>> = (() => {
    try {
      const v = JSON.parse(localStorage.getItem(unconfirmedKey) || '{}');
      return v && typeof v === 'object' ? v : {};
    } catch {
      return {};
    }
  })();
  const saveUnconfirmed = () => {
    try {
      localStorage.setItem(unconfirmedKey, JSON.stringify(unconfirmed));
    } catch {}
  };
  const waitingFor = (kind: Kind, biz: string) => ((unconfirmed[kind] ||= {})[biz] ||= {});
  const write = (kind: Kind, biz: string, record: any) => {
    const cfg = KINDS[kind];
    waitingFor(kind, biz)[String(record.id)] = fingerprint(toCloudData(kind, record));
    saveUnconfirmed();
    const ref = doc(db, cfg.collection, cloudDocId(uid, biz, record.id));
    const body = {
      userId: uid,
      businessType: biz,
      recordId: String(record.id),
      data: toCloudData(kind, record),
      updatedAt: new Date().toISOString(),
    };
    // Not awaited: Firestore sends it when it can (offline writes wait in its queue).
    setDoc(ref, body).catch((e) => onError(e, `${cfg.collection}/${ref.id}`));
  };
  const remove = (kind: Kind, biz: string, recordId: string) => {
    const cfg = KINDS[kind];
    const ref = doc(db, cfg.collection, cloudDocId(uid, biz, recordId));
    deleteDoc(ref).catch((e) => onError(e, `${cfg.collection}/${ref.id}`));
  };

  // A list was saved on this device: send what changed.
  const onLocalSave = (kind: Kind) => () => {
    if (stopped || applying) return;
    if (!ready[kind]) {
      for (const biz of BUSINESS_TYPES) {
        const base = baseline[kind].get(biz) || new Map<string, string>();
        const set = changedEarly[kind].get(biz) || new Set<string>();
        const now = readLocal(kind, biz);
        for (const r of now) if (base.get(String(r.id)) !== stable(toCloudData(kind, r))) set.add(String(r.id));
        changedEarly[kind].set(biz, set);
        if (KINDS[kind].deletable) {
          const ids = new Set(now.map((r) => String(r.id)));
          const gone = removedEarly[kind].get(biz) || new Set<string>();
          for (const id of base.keys()) if (!ids.has(id)) gone.add(id);
          removedEarly[kind].set(biz, gone);
        }
      }
      return;
    }
    const cfg = KINDS[kind];
    for (const biz of BUSINESS_TYPES) {
      const cloud = lastCloud[kind].get(biz) || new Map<string, any>();
      const local = readLocal(kind, biz);
      const localIds = new Set<string>();
      for (const r of local) {
        const id = String(r.id);
        localIds.add(id);
        const c = cloud.get(id);
        if (!c) write(kind, biz, r);
        else if (!cfg.immutable && !same(kind, c, r)) write(kind, biz, r);
      }
      // A full list keeps only its newest MAX_LOCAL records on the device. The older ones it
      // dropped are still in the cloud and must stay there.
      if (cfg.deletable && local.length < MAX_LOCAL) for (const id of cloud.keys()) if (!localIds.has(id)) remove(kind, biz, id);
    }
  };

  const unsubs: Array<() => void> = [];
  for (const kind of Object.keys(KINDS) as Kind[]) {
    const cfg = KINDS[kind];
    const handler = onLocalSave(kind);
    window.addEventListener(cfg.event, handler);
    unsubs.push(() => window.removeEventListener(cfg.event, handler));

    const unsub = onSnapshot(
      query(collection(db, cfg.collection), where('userId', '==', uid)),
      { includeMetadataChanges: false },
      (snap) => {
        if (stopped) return;
        const fromServer = !snap.metadata.fromCache;
        const byBiz = new Map<string, Map<string, any>>();
        snap.forEach((d) => {
          const v = d.data() as any;
          if (!v || typeof v.businessType !== 'string' || !v.data || typeof v.data !== 'object') return;
          const rec = { ...v.data, id: v.recordId };
          if (isSample(kind, rec)) return;
          if (!byBiz.has(v.businessType)) byBiz.set(v.businessType, new Map());
          byBiz.get(v.businessType)!.set(String(v.recordId), rec);
        });
        applying = true;
        try {
          for (const biz of BUSINESS_TYPES) {
            const cloud = byBiz.get(biz) || new Map<string, any>();
            // Deleted on this device before the cloud's first answer: delete it there too.
            for (const id of removedEarly[kind].get(biz) || []) {
              if (cloud.has(id)) {
                cloud.delete(id);
                remove(kind, biz, id);
              }
            }
            const local = readLocal(kind, biz);
            if (!cloud.size && !local.length) {
              lastCloud[kind].set(biz, cloud);
              continue;
            }
            const seen = readSeen(uid, kind, biz);
            const keepLocal = new Set<string>(changedEarly[kind].get(biz) || []);
            const waiting = waitingFor(kind, biz);
            let changedWaiting = false;
            for (const r of local) {
              const id = String(r.id);
              const mine = waiting[id];
              if (mine === undefined) continue;
              const c = cloud.get(id);
              if (c && fingerprint(toCloudData(kind, c)) === mine) {
                delete waiting[id]; // the cloud shows our write
                changedWaiting = true;
              } else if (mine === fingerprint(toCloudData(kind, r))) {
                keepLocal.add(id); // still on its way, or lost when the app closed: keep and resend
              } else {
                delete waiting[id]; // changed again since; the newer save is tracked instead
                changedWaiting = true;
              }
            }
            if (changedWaiting) saveUnconfirmed();
            const { merged, upload } = mergeRecords(kind, local, cloud, seen, fromServer, keepLocal);
            lastCloud[kind].set(biz, cloud);
            for (const id of cloud.keys()) seen.add(id);
            writeSeen(uid, kind, biz, seen);
            if (stable(merged) !== stable(local)) {
              try {
                localStorage.setItem(cfg.storageKey(biz), JSON.stringify(merged));
              } catch {}
              window.dispatchEvent(new CustomEvent(cfg.event, { detail: biz }));
              window.dispatchEvent(new CustomEvent('terit:cloud-records', { detail: { kind, biz } }));
            }
            for (const r of upload) write(kind, biz, r);
          }
        } finally {
          applying = false;
        }
        ready[kind] = true;
        changedEarly[kind].clear();
        removedEarly[kind].clear();
      },
      (error) => onError(error, cfg.collection)
    );
    unsubs.push(unsub);
  }

  return () => {
    stopped = true;
    for (const u of unsubs) {
      try {
        u();
      } catch {}
    }
  };
}
