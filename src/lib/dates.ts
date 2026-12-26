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
const MONTHS_TI = ['መስከረም', 'ጥቅምቲ', 'ሕዳር', 'ታሕሳስ', 'ጥሪ', 'ለካቲት', 'መጋቢት', 'ሚያዝያ', 'ግንቦት', 'ሰነ', 'ሓምለ', 'ነሓሰ', 'ጳጉሜን'];
const MONTHS_LATIN = ['Meskerem', 'Tikimt', 'Hidar', 'Tahsas', 'Tir', 'Yekatit', 'Megabit', 'Miyazya', 'Ginbot', 'Sene', 'Hamle', 'Nehase', 'Pagume'];
const DAYS_AM = ['እሑድ', 'ሰኞ', 'ማክሰኞ', 'ረቡዕ', 'ሐሙስ', 'ዓርብ', 'ቅዳሜ'];
const DAYS_TI = ['ሰንበት', 'ሰኑይ', 'ሰሉስ', 'ረቡዕ', 'ሓሙስ', 'ዓርቢ', 'ቀዳም'];

const GREGORIAN: Record<string, { months: string[]; days: string[] }> = {
  om: {
    months: ['Amajjii', 'Guraandhala', 'Bitootessa', 'Ebla', 'Caamsaa', 'Waxabajjii', 'Adooleessa', 'Hagayya', 'Fuulbana', 'Onkololeessa', 'Sadaasa', 'Mudde'],
    days: ['Dilbata', 'Wiixata', 'Kibxata', 'Roobii', 'Kamisa', 'Jimaata', 'Sanbata'],
  },
  ti: {
    months: ['ጥሪ', 'ለካቲት', 'መጋቢት', 'ሚያዝያ', 'ግንቦት', 'ሰነ', 'ሓምለ', 'ነሓሰ', 'መስከረም', 'ጥቅምቲ', 'ሕዳር', 'ታሕሳስ'],
    days: DAYS_TI,
  },
  so: {
    months: ['Janaayo', 'Febraayo', 'Maarso', 'Abriil', 'Maajo', 'Juun', 'Luuliyo', 'Ogosto', 'Sebtembar', 'Oktoobar', 'Nofembar', 'Diseembar'],
    days: ['Axad', 'Isniin', 'Talaado', 'Arbaco', 'Khamiis', 'Jimce', 'Sabti'],
  },
};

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
    // Browsers ship no Oromo, Tigrinya or Somali month names and would silently print English ones.
    const names = GREGORIAN[lang];
    if (names) {
      const month = names.months[d.getMonth()];
      return `${style === 'long' ? `${names.days[d.getDay()]}${lang === 'ti' ? '፣' : ','} ` : ''}${d.getDate()} ${month} ${d.getFullYear()}${time}`;
    }
    const opts: Intl.DateTimeFormatOptions =
      style === 'long' ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'short', year: 'numeric' };
    return d.toLocaleDateString(lang === 'am' ? 'am' : undefined, { ...opts, calendar: 'gregory' }) + time;
  }
  const e = toEthiopian(d);
  const geez = lang === 'am' || lang === 'ti';
  const month = (lang === 'ti' ? MONTHS_TI : geez ? MONTHS_GEEZ : MONTHS_LATIN)[e.month - 1];
  if (geez) {
    const wd = (lang === 'ti' ? DAYS_TI : DAYS_AM)[d.getDay()];
    return `${style === 'long' ? `${wd}፣ ` : ''}${month} ${e.day}${lang === 'ti' ? '፣' : ' ቀን'} ${e.year} ዓ.ም.${time}`;
  }
  const wd = style === 'long' ? `${GREGORIAN[lang]?.days[d.getDay()] ?? d.toLocaleDateString('en', { weekday: 'long' })}, ` : '';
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
