import { toCsv } from './csv';

describe('toCsv', () => {
  it('writes a UTF-8 BOM, escaped cells, and CRLF line endings', () => {
    expect(toCsv(['יום', 'חדר'], [['ראשון', 'חדר "א", 1']])).toBe(
      '\uFEFFיום,חדר\r\nראשון,"חדר ""א"", 1"\r\n',
    );
  });

  it('keeps text that looks like a formula as plain text', () => {
    expect(toCsv(['מורה'], [['=HYPERLINK("x")'], ['+1'], ['-a'], ['@b']])).toBe(
      '\uFEFFמורה\r\n"\'=HYPERLINK(""x"")"\r\n\'+1\r\n\'-a\r\n\'@b\r\n',
    );
  });

  it('writes numbers as they are and empty cells for missing values', () => {
    expect(toCsv(['שעה', 'חדר'], [[-1, null]])).toBe('\uFEFFשעה,חדר\r\n-1,\r\n');
  });

  it('writes a header row when there are no lessons', () => {
    expect(toCsv(['יום', 'שעה'], [])).toBe('\uFEFFיום,שעה\r\n');
  });
});
