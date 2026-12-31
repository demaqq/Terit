// CSV export helpers. A cell that starts with = + - @ (or a tab/return) is run as a formula when the
// file is opened in Excel or Google Sheets, so an item called "=HYPERLINK(...)" could act on the
// owner's computer. Such text gets a leading apostrophe, which spreadsheets show as plain text.
// Numbers (including negative ones) are written as they are.

const FORMULA_START = /^(?:[=+@\t\r]|-(?![\d.]))/;

/** One quoted CSV cell. Empty for null/undefined (never the word "undefined"). */
export const csvCell = (value: string | number | null | undefined): string => {
  if (value === null || value === undefined) return '""';
  let text = String(value);
  if (typeof value === 'string' && FORMULA_START.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

/** Undo csvCell's apostrophe when a Terit export is imported again. */
export const unguardCsvText = (text: string): string =>
  text.startsWith("'") && FORMULA_START.test(text.slice(1)) ? text.slice(1) : text;
