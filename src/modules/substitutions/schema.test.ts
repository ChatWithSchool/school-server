import { assignSubstituteSchema } from './schema';

const valid = { date: '2026-10-18', substituteTeacherId: '000000000000000000000003' };

describe('assignSubstituteSchema', () => {
  it('accepts a valid body', () => {
    expect(assignSubstituteSchema.safeParse(valid).success).toBe(true);
  });

  it('rejects a missing date or a missing substitute', () => {
    expect(
      assignSubstituteSchema.safeParse({ substituteTeacherId: valid.substituteTeacherId }).success,
    ).toBe(false);
    expect(assignSubstituteSchema.safeParse({ date: valid.date }).success).toBe(false);
  });

  it('rejects a date with the wrong format or a day that does not exist', () => {
    expect(assignSubstituteSchema.safeParse({ ...valid, date: '18/10/2026' }).success).toBe(false);
    expect(assignSubstituteSchema.safeParse({ ...valid, date: '2026-02-31' }).success).toBe(false);
  });

  it('rejects a substitute id that is not an ObjectId', () => {
    expect(assignSubstituteSchema.safeParse({ ...valid, substituteTeacherId: 'abc' }).success).toBe(
      false,
    );
  });
});
