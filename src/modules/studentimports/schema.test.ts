import { importCommitSchema, importFileSchema } from './schema';

const file = { fileName: 'students.csv', csv: 'שם פרטי\nנועה' };
const commit = { ...file, jobId: '64b0000000000000000000aa' };

describe('student import schemas', () => {
  it('accepts valid bodies, and keeps the csv as it was sent', () => {
    const csv = '\n' + file.csv + '\n';
    expect(importFileSchema.parse({ ...file, csv }).csv).toBe(csv);
    expect(importCommitSchema.safeParse(commit).success).toBe(true);
  });

  it.each([
    ['no file name', { fileName: undefined }],
    ['an empty file name', { fileName: ' ' }],
    ['a file name that is too long', { fileName: 'a'.repeat(201) }],
    ['no csv', { csv: undefined }],
    ['an empty csv', { csv: ' \n ' }],
    ['a csv that is too long', { csv: 'a'.repeat(2_000_001) }],
  ])('rejects %s', (_name, change) => {
    expect(importFileSchema.safeParse({ ...file, ...change }).success).toBe(false);
    expect(importCommitSchema.safeParse({ ...commit, ...change }).success).toBe(false);
  });

  it('requires a valid jobId in commit', () => {
    expect(importCommitSchema.safeParse(file).success).toBe(false);
    expect(importCommitSchema.safeParse({ ...file, jobId: 'abc' }).success).toBe(false);
  });
});
