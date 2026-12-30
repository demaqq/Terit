// How the business profile moves between this device and the cloud when signed in.
// Kept free of Firebase so it can be tested on its own (tests/profileSync.test.ts).

/**
 * The profile fields to send for one edit: only the fields this edit changed, never the whole
 * profile, because this device's copy may be older than another device's edits. Fridge readings
 * are left out (they are appended one by one elsewhere) and so are undefined values.
 */
export function profileFieldsToSend<T extends Record<string, unknown>>(update: Partial<T>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(update)) {
    if (key === 'fridgeReadings' || value === undefined) continue;
    out[key] = value;
  }
  return out;
}

/**
 * The fields of a profile snapshot from the cloud that differ from the copy seen before it
 * (fridge readings excluded: they are merged, not replaced). With no earlier copy, nothing
 * counts as changed: the sign-in read already applied it.
 */
export function remoteProfileChanges(
  before: Record<string, unknown> | null,
  remote: Record<string, unknown>
): Record<string, unknown> {
  const base = before || remote;
  const changed: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(remote)) {
    if (key === 'fridgeReadings') continue;
    if (JSON.stringify(value) !== JSON.stringify(base[key])) changed[key] = value;
  }
  return changed;
}
