import { studentInputSchema } from './schema';

const valid = {
  firstName: 'נועם',
  lastName: 'כהן',
  nationalId: '000000018',
  classId: '64b000000000000000000003',
  birthDate: '2012-05-01',
  guardians: [{ name: 'רונית כהן', relation: 'אמא', phone: '050-1234567' }],
  tags: ['מעקב'],
};

describe('studentInputSchema', () => {
  it('accepts a valid body', () => {
    expect(studentInputSchema.safeParse(valid).success).toBe(true);
  });

  it('rejects a body without a first name', () => {
    expect(studentInputSchema.safeParse({ ...valid, firstName: undefined }).success).toBe(false);
  });

  it('rejects a body without a class', () => {
    expect(studentInputSchema.safeParse({ ...valid, classId: undefined }).success).toBe(false);
  });

  it('rejects an invalid national id (check digit)', () => {
    expect(studentInputSchema.safeParse({ ...valid, nationalId: '123456789' }).success).toBe(false);
  });

  it('rejects a class id that is not an ObjectId', () => {
    expect(studentInputSchema.safeParse({ ...valid, classId: 'abc' }).success).toBe(false);
  });

  it('rejects a birth date that is not YYYY-MM-DD', () => {
    expect(studentInputSchema.safeParse({ ...valid, birthDate: '1/5/2012' }).success).toBe(false);
  });

  it('rejects a guardian without a name', () => {
    const body = { ...valid, guardians: [{ name: '', phone: '050-1234567' }] };
    expect(studentInputSchema.safeParse(body).success).toBe(false);
  });

  it('rejects an invalid guardian email', () => {
    const body = { ...valid, guardians: [{ name: 'רונית כהן', email: 'not-an-email' }] };
    expect(studentInputSchema.safeParse(body).success).toBe(false);
  });

  it('drops institutionId from the body (it always comes from the token)', () => {
    const result = studentInputSchema.safeParse({
      ...valid,
      institutionId: '64b000000000000000000009',
    });
    expect(result.success).toBe(true);
    expect(result.success && 'institutionId' in result.data).toBe(false);
  });
});
