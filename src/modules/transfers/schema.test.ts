import { studentTransferSchema } from './schema';

const valid = { toClassId: '64b0000000000000000000aa', effectiveDate: '2026-10-20' };
const ok = (body: object) => studentTransferSchema.safeParse(body).success;

describe('studentTransferSchema', () => {
  it('accepts a valid body, and confirmGradeChange is false by default', () => {
    expect(studentTransferSchema.parse(valid)).toEqual({ ...valid, confirmGradeChange: false });
    expect(ok({ ...valid, reason: 'בקשת ההורים', confirmGradeChange: true })).toBe(true);
  });

  it('requires toClassId and effectiveDate', () => {
    expect(ok({ effectiveDate: valid.effectiveDate })).toBe(false);
    expect(ok({ toClassId: valid.toClassId })).toBe(false);
  });

  it.each([
    ['an id that is not an ObjectId', { toClassId: 'abc' }],
    ['another date format', { effectiveDate: '20/10/2026' }],
    ['a day that does not exist', { effectiveDate: '2026-02-31' }],
    ['a month that does not exist', { effectiveDate: '2026-13-01' }],
    ['an empty reason', { reason: '  ' }],
    ['a reason that is too long', { reason: 'א'.repeat(501) }],
    ['confirmGradeChange as text', { confirmGradeChange: 'true' }],
  ])('rejects %s', (_name, change) => {
    expect(ok({ ...valid, ...change })).toBe(false);
  });
});
