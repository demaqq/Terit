import type { AttendanceLog, CreditRecord, StaffMember } from '../types/inventory';

/**
 * Earlier versions filled the credit ledger and staff roster with made-up people, and saved
 * them on the device as if they were real. These identify those exact rows so they can be
 * dropped on load; anything the owner entered has a different id and is never matched.
 */
const SAMPLE_CREDIT = new Set([
  'cr-ph-1|INV-PH-2026-081',
  'cr-ph-2|INV-PH-2026-094',
  'cr-ph-3|INV-PH-2026-102',
  'cr-bld-1|INV-BLD-2026-201',
  'cr-bld-2|INV-BLD-2026-214',
  'cr-bld-3|INV-BLD-2026-198',
  'cr-sm-1|INV-SM-2026-304',
  'cr-sm-2|INV-SM-2026-312',
  'cr-sm-3|INV-SM-2026-299',
  'cr-mm-1|INV-MM-2026-041',
  'cr-mm-2|INV-MM-2026-049',
  'cr-sh-1|INV-SH-2026-118',
  'cr-sh-2|INV-SH-2026-109',
  'cr-st-1|INV-WH-2026-508',
  'cr-st-2|INV-WH-2026-491',
  'cr-oth-1|INV-GEN-2026-071',
  'cr-oth-2|INV-GEN-2026-064',
]);

const SAMPLE_STAFF = new Set([
  'st-ph-1|Tigist Mengistu',
  'st-ph-2|Dr. Abel Teshome',
  'st-ph-3|Selamawit Kebede',
  'st-bld-1|Solomon Bekele',
  'st-bld-2|Girum Desta',
  'st-bld-3|Biniam Girma',
  'st-sm-1|Bethelhem Tilahun',
  'st-sm-2|Henok Asfaw',
  'st-sm-3|Martha Yohannes',
  'st-mm-1|Eyerusalem Ayele',
  'st-mm-2|Abdisa Megersa',
  'st-sh-1|Ruth Worku',
  'st-sh-2|Bereket Alemu',
  'st-sh-3|Saron Dereje',
  'st-wh-1|Dawit Yohannes',
  'st-wh-2|Tsegaye Mulatu',
  'st-wh-3|Merhawit Haile',
  'st-oth-1|Yonas Desta',
  'st-oth-2|Mahi Gebremichael',
]);

export const isSampleCredit = (r: CreditRecord) => SAMPLE_CREDIT.has(`${r.id}|${r.invoiceNumber}`);

/** A sample person the owner gave a PIN to is in use, so they are kept. */
export const isSampleStaff = (s: StaffMember) => !s.pinHash && SAMPLE_STAFF.has(`${s.id}|${s.name}`);

/** Sample attendance rows were numbered `att-<business>-1`, `att-<business>-2`. */
export const isSampleAttendance = (a: AttendanceLog) => /^att-[a-z]+-\d$/.test(a.id);
