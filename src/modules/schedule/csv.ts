const BOM = '\uFEFF';

/**
 * Text that Excel would run as a formula (CSV injection): a name such as "=HYPERLINK(...)" is
 * written with a leading apostrophe so it stays plain text. Numbers are written as they are.
 * The apostrophe is part of the file text: the import (deferred from v1-lite) must remove it when
 * a cell starts with an apostrophe followed by one of these characters, or "-a" comes back as "'-a".
 */
const FORMULA_START = /^[=+\-@\t\r]/;

function escapeCell(value: string | number | undefined | null): string {
  let text = value == null ? '' : String(value);
  if (typeof value === 'string' && FORMULA_START.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const lines = [headers, ...rows].map((row) => row.map(escapeCell).join(','));
  return BOM + lines.join('\r\n') + '\r\n';
}
