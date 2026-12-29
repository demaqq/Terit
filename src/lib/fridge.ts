import type { FridgeId, FridgeReading, InventoryItem } from '../types/inventory';

/** Safe storage range for vaccines, insulin and other cold-chain medicine (°C). */
export const FRIDGE_MIN_C = 2;
export const FRIDGE_MAX_C = 8;
/** A reading older than this no longer says anything about the fridge now. */
const STALE_MS = 24 * 60 * 60 * 1000;
/** Readings kept on screen and on the device: about three months at two checks a day for two fridges. */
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

/** Readings merged from several devices, latest first. */
export const newestFirst = (readings: FridgeReading[]): FridgeReading[] =>
  [...readings].sort((a, b) => b.at.localeCompare(a.at)).slice(0, MAX_READINGS);

export const addReading = (readings: FridgeReading[] | undefined, reading: FridgeReading): FridgeReading[] =>
  newestFirst([reading, ...(readings || [])]);

/**
 * Medicine that has to stay in a fridge, judged by its name, notes and location. The category is
 * left out: "Antibiotics & Vaccines" and "Cough, Cold & Allergy" hold mostly shelf medicine.
 */
export const needsFridge = (item: Pick<InventoryItem, 'name' | 'description' | 'location'>): boolean =>
  /insulin|vaccine|oxytocin|fridge|refrigerat|cold[ -](chain|storage|room)|(?<!\d)2\s*°?c?\s*[-–]\s*8(?!\d)/i.test(
    `${item.name} ${item.description || ''} ${item.location || ''}`
  );
