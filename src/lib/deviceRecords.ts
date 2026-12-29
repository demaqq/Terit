/**
 * Debts, sales, expenses, staff, PINs and attendance are kept only on this device, so signing
 * out must not erase them. They are set aside under the account's own key, out of reach of the
 * next person who signs in here, and put back when the same account returns.
 */
const DEVICE_ONLY = /^terit_(credit_records|sales|expenses|staff|owner_pin|attendance)_|^terit_pharma_quarantine$/;
const OWNER = 'terit_device_owner';
const keptPrefix = (uid: string) => `teritkeep:${uid}:`;

const keysMatching = (test: (key: string) => boolean): string[] =>
  Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) || '').filter(test);

/** Two saved lists joined by id, so records made before signing in are not lost either. */
function joinLists(kept: string, current: string | null): string {
  if (!current) return kept;
  try {
    const a = JSON.parse(kept);
    const b = JSON.parse(current);
    if (!Array.isArray(a) || !Array.isArray(b)) return kept;
    const idOf = (x: unknown) => (x && typeof x === 'object' ? (x as { id?: string }).id : x);
    const seen = new Set(a.map(idOf));
    return JSON.stringify([...b.filter((x) => !seen.has(idOf(x))), ...a]);
  } catch {
    return kept;
  }
}

/** Set the signed-in account's records aside. Does nothing for guests. */
export function setAsideDeviceRecords(): void {
  try {
    const uid = localStorage.getItem(OWNER);
    if (!uid) return;
    for (const key of keysMatching((k) => DEVICE_ONLY.test(k))) {
      const value = localStorage.getItem(key)!;
      localStorage.removeItem(key); // first, so there is room for the copy when storage is nearly full
      try {
        localStorage.setItem(keptPrefix(uid) + key, value);
      } catch {
        localStorage.setItem(key, value);
      }
    }
    localStorage.removeItem(OWNER);
  } catch {
    /* storage blocked: nothing was saved on this device either */
  }
}

/** Put this account's records back, first setting aside any that belong to another account. */
export function bringBackDeviceRecords(uid: string): void {
  try {
    const owner = localStorage.getItem(OWNER);
    if (owner && owner !== uid) setAsideDeviceRecords();
    localStorage.setItem(OWNER, uid);
    const prefix = keptPrefix(uid);
    for (const kept of keysMatching((k) => k.startsWith(prefix))) {
      const key = kept.slice(prefix.length);
      const value = localStorage.getItem(kept)!;
      const joined = joinLists(value, localStorage.getItem(key));
      localStorage.removeItem(kept);
      try {
        localStorage.setItem(key, joined);
      } catch {
        localStorage.setItem(kept, value);
      }
    }
  } catch {
    /* storage blocked */
  }
}
