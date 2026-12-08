import { useCallback } from 'react';
import { useInventory } from '../context/InventoryContext';

/** Gregorian date -> Ethiopian (Ge'ez) calendar year, month (1-13), day, via the Julian day number. */
export function toEthiopian(d: Date): { year: number; month: number; day: number } {
  const y = d.getFullYear(), m = d.getMonth() + 1, day = d.getDate();
  const a = Math.floor((14 - m) / 12), yy = y + 4800 - a, mm = m + 12 * a - 3;
  const jdn = day + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
  const r = (jdn - 1723856) % 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);
  return { year: 4 * Math.floor((jdn - 1723856) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460), month: Math.floor(n / 30) + 1, day: (n % 30) + 1 };
}

const MONTHS_GEEZ = ['መስከረም', 'ጥቅምት', 'ኅዳር', 'ታኅሣሥ', 'ጥር', 'የካቲት', 'መጋቢት', 'ሚያዝያ', 'ግንቦት', 'ሰኔ', 'ሐምሌ', 'ነሐሴ', 'ጳጉሜን'];
const MONTHS_LATIN = ['Meskerem', 'Tikimt', 'Hidar', 'Tahsas', 'Tir', 'Yekatit', 'Megabit', 'Miyazya', 'Ginbot', 'Sene', 'Hamle', 'Nehase', 'Pagume'];
const DAYS_AM = ['እሑድ', 'ሰኞ', 'ማክሰኞ', 'ረቡዕ', 'ሐሙስ', 'ዓርብ', 'ቅዳሜ'];
const DAYS_TI = ['ሰንበት', 'ሰኑይ', 'ሰሉስ', 'ረቡዕ', 'ሓሙስ', 'ዓርቢ', 'ቀዳም'];

export type DateStyle = 'short' | 'long' | 'datetime';
export type CalendarKind = 'ethiopian' | 'gregorian';

/** Parse "2026-12-08" as a local calendar day (not UTC midnight), anything else via Date. */
function parse(value: string | number | Date): Date | null {
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d;
}

export function formatDate(value: string | number | Date | undefined | null, calendar: CalendarKind, lang: string, style: DateStyle = 'short'): string {
  if (value === undefined || value === null || value === '') return '—';
  const d = parse(value);
  if (!d) return String(value);
  const time = style === 'datetime' ? ` ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : '';
  if (calendar === 'gregorian') {
    const opts: Intl.DateTimeFormatOptions =
      style === 'long' ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'short', year: 'numeric' };
    return d.toLocaleDateString(undefined, opts) + time;
  }
  const e = toEthiopian(d);
  const geez = lang === 'am' || lang === 'ti';
  const month = (geez ? MONTHS_GEEZ : MONTHS_LATIN)[e.month - 1];
  if (geez) {
    const wd = (lang === 'ti' ? DAYS_TI : DAYS_AM)[d.getDay()];
    return `${style === 'long' ? `${wd}፣ ` : ''}${month} ${e.day} ቀን ${e.year} ዓ.ም.${time}`;
  }
  const wd = style === 'long' ? `${d.toLocaleDateString('en', { weekday: 'long' })}, ` : '';
  return `${wd}${month} ${e.day}, ${e.year} E.C.${time}`;
}

/** The calendar this business uses: its own setting, else Ethiopian for Amharic/Tigrinya. */
export function useCalendar(): CalendarKind {
  const { companyProfile, language } = useInventory();
  return companyProfile.calendar || (language === 'am' || language === 'ti' ? 'ethiopian' : 'gregorian');
}

/** fd(value, style) formats a date in the business's calendar and the interface language. */
export function useFormatDate() {
  const { language } = useInventory();
  const calendar = useCalendar();
  return useCallback((value: string | number | Date | undefined | null, style: DateStyle = 'short') => formatDate(value, calendar, language, style), [calendar, language]);
}
