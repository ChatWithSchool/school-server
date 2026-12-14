/** Reads the students CSV the same way as the S05 screen (src/screens/S05-students-import/csv.ts). */

const COLUMNS = {
  firstName: 'שם פרטי',
  lastName: 'שם משפחה',
  nationalId: 'תעודת זהות',
  className: 'כיתה',
  birthDate: 'תאריך לידה',
} as const;
type ColumnKey = keyof typeof COLUMNS;

/** One student row. `row` is its line in the file: the header is line 1. */
export type CsvStudentRow = { row: number } & Record<ColumnKey, string>;

// the header may have the Hebrew name, the English name or a common short form
const HEADERS = new Map<string, ColumnKey>([
  ...(Object.keys(COLUMNS) as ColumnKey[]).flatMap((key): [string, ColumnKey][] => [
    [key.toLowerCase(), key],
    [COLUMNS[key], key],
  ]),
  ['class', 'className'],
  ['ת.ז.', 'nationalId'],
  ['ת"ז', 'nationalId'],
]);

/** Splits CSV text into rows of cells: quoted cells ("a, b", and "" for a quote), CRLF and a BOM. */
export function parseCsv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (src[i + 1] === '"') cell += src[i++];
      else quoted = false;
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      rows.push([...row, cell]);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

/** The student rows, or the names of the columns missing from the header. Empty lines are skipped. */
export function readStudentRows(text: string): { rows: CsvStudentRow[]; missing: string[] } {
  const [header = [], ...lines] = parseCsv(text);
  const index = new Map<ColumnKey, number>();
  header.forEach((title, i) => {
    const key = HEADERS.get(title.trim().toLowerCase());
    if (key && !index.has(key)) index.set(key, i);
  });
  const missing = (Object.keys(COLUMNS) as ColumnKey[])
    .filter((key) => key !== 'birthDate' && !index.has(key)) // birthDate is optional
    .map((key) => COLUMNS[key]);
  if (missing.length) return { rows: [], missing };

  const rows = lines.flatMap((cells, i): CsvStudentRow[] => {
    if (cells.every((c) => !c.trim())) return [];
    const get = (key: ColumnKey) => (cells[index.get(key) ?? -1] ?? '').trim();
    return [
      {
        row: i + 2,
        firstName: get('firstName'),
        lastName: get('lastName'),
        nationalId: get('nationalId'),
        className: get('className'),
        birthDate: get('birthDate'),
      },
    ];
  });
  return { rows, missing: [] };
}
