/**
 * The calendar day on this device as YYYY-MM-DD. toISOString().split('T')[0] gives the UTC day,
 * which in Ethiopia (UTC+3) is still yesterday until 03:00, so a credit sale made after midnight
 * was dated the day before and fell due a day early.
 */
export const localIsoDay = (d: Date = new Date()): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
