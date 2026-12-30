import type { FridgeId, FridgeReading, InventoryItem } from '../types/inventory';

/** Safe storage range for vaccines, insulin and other cold-chain medicine (°C). */
export const FRIDGE_MIN_C = 2;
export const FRIDGE_MAX_C = 8;
/** A reading older than this no longer says anything about the fridge now. */
const STALE_MS = 24 * 60 * 60 * 1000;
/** Readings kept in the profile: about three months at two checks a day for two fridges. */
const MAX_READINGS = 400;

export const FRIDGES: { id: FridgeId; nameKey: string }[] = [
  { id: 'vaccine', nameKey: 'industry_tools_vaccine_fridge' },
  { id: 'insulin', nameKey: 'industry_tools_insulin_refrigerator' },
];

export type FridgeStatus = 'none' | 'ok' | 'stale' | 'out';

/** Digits a person typed, or null when it is empty or cannot be a fridge temperature. */
export function parseTemp(text: string): number | null {
  const value = Number(text.trim().replace(',', '.'));
  if (!text.trim() || !Number.isFinite(value) || value < -50 || value > 60) return null;
  return Math.round(value * 10) / 10;
}

export const inRange = (tempC: number) => tempC >= FRIDGE_MIN_C && tempC <= FRIDGE_MAX_C;

export function latestReading(readings: FridgeReading[] | undefined, fridge: FridgeId): FridgeReading | undefined {
  return (readings || []).filter((r) => r.fridge === fridge).reduce<FridgeReading | undefined>((a, r) => (!a || r.at > a.at ? r : a), undefined);
}

/** Out of range wins over stale: an old bad reading still needs action. */
export function fridgeStatus(reading: FridgeReading | undefined, now = Date.now()): FridgeStatus {
  if (!reading) return 'none';
  if (!inRange(reading.tempC)) return 'out';
  return now - new Date(reading.at).getTime() > STALE_MS ? 'stale' : 'ok';
}

export const addReading = (readings: FridgeReading[] | undefined, reading: FridgeReading): FridgeReading[] =>
  [reading, ...(readings || [])].slice(0, MAX_READINGS);

const readingKey = (r: FridgeReading) => `${r.fridge}|${r.at}`;

const isReading = (r: unknown): r is FridgeReading => {
  const v = r as Partial<FridgeReading> | null;
  return !!v && typeof v === 'object' && FRIDGES.some((f) => f.id === v.fridge) &&
    typeof v.tempC === 'number' && Number.isFinite(v.tempC) && typeof v.at === 'string' && !Number.isNaN(Date.parse(v.at));
};

/**
 * Every valid reading from all the given lists, once each, newest first. Used so a reading
 * logged on one phone (or offline) is never dropped when another copy of the log is saved.
 */
export function mergeReadings(...lists: (FridgeReading[] | undefined)[]): FridgeReading[] {
  const byKey = new Map<string, FridgeReading>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const r of list) if (isReading(r) && !byKey.has(readingKey(r))) byKey.set(readingKey(r), r);
  }
  return [...byKey.values()].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, MAX_READINGS);
}

/** Readings in `next` that are not in `before`. */
export const newReadings = (before: FridgeReading[] | undefined, next: FridgeReading[] | undefined): FridgeReading[] => {
  const known = new Set((before || []).filter(isReading).map(readingKey));
  return (next || []).filter((r) => isReading(r) && !known.has(readingKey(r)));
};

/**
 * Medicine that has to stay in a fridge, judged by its name, notes and location. The category is
 * left out: "Antibiotics & Vaccines" and "Cough, Cold & Allergy" hold mostly shelf medicine.
 */
export const needsFridge = (item: Pick<InventoryItem, 'name' | 'description' | 'location'>): boolean =>
  /insulin|vaccine|oxytocin|fridge|refrigerat|cold[ -](chain|storage|room)|(?<!\d)2\s*°?c?\s*[-–]\s*8(?!\d)/i.test(
    `${item.name} ${item.description || ''} ${item.location || ''}`
  );
