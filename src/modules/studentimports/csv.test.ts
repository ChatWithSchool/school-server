import { parseCsv, readStudentRows } from './csv';

describe('students CSV', () => {
  it('reads quoted cells, CRLF and a byte order mark', () => {
    expect(parseCsv('﻿a,"b, ""c"""\r\n1,2\r\n')).toEqual([
      ['a', 'b, "c"'],
      ['1', '2'],
    ]);
  });

  it('keeps the line numbers of the file when there are empty lines', () => {
    const csv = 'שם משפחה,שם פרטי,ת.ז.,class\n\nכהן, נועה ,123456782,ז1';
    expect(readStudentRows(csv)).toEqual({
      missing: [],
      rows: [
        {
          row: 3,
          firstName: 'נועה',
          lastName: 'כהן',
          nationalId: '123456782',
          className: 'ז1',
          birthDate: '',
        },
      ],
    });
  });

  it('lists the missing columns, without the optional birth date', () => {
    expect(readStudentRows('שם פרטי,שם משפחה\nנועה,כהן').missing).toEqual(['תעודת זהות', 'כיתה']);
  });
});
