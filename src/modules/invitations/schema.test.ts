import { acceptInviteSchema, passwordSchema } from './schema';

const valid = { firstName: 'דנה', lastName: 'כהן', password: 'Secret123' };

const messagesFor = (input: unknown) => {
  const r = acceptInviteSchema.safeParse(input);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};

describe('passwordSchema (password policy v1)', () => {
  it('accepts 8+ characters with an English letter and a digit', () => {
    expect(passwordSchema.safeParse('abcdefg1').success).toBe(true);
    expect(passwordSchema.safeParse('סיסמהטובהA1').success).toBe(true);
  });

  it.each([
    ['too short', 'abc12', 'לפחות 8 תווים'],
    ['no digit', 'abcdefgh', 'ספרה'],
    ['no English letter', '12345678', 'אות אחת באנגלית'],
    ['too long', `a1${'x'.repeat(127)}`, 'ארוכה מדי'],
  ])('blocks a weak password (%s) and explains why', (_case, password, reason) => {
    const r = passwordSchema.safeParse(password);
    expect(r.success).toBe(false);
    expect(r.success ? '' : r.error.issues[0].message).toContain(reason);
  });
});

describe('acceptInviteSchema', () => {
  it('accepts the required fields and trims names', () => {
    const r = acceptInviteSchema.parse({ ...valid, firstName: '  דנה ' });
    expect(r).toEqual({ ...valid, firstName: 'דנה' });
  });

  it('treats an empty phone as no phone, and accepts a real one', () => {
    expect(acceptInviteSchema.parse({ ...valid, phone: '' }).phone).toBeUndefined();
    expect(acceptInviteSchema.parse({ ...valid, phone: '050-1234567' }).phone).toBe('050-1234567');
  });

  it('rejects a phone with letters', () => {
    expect(messagesFor({ ...valid, phone: 'abc-defg' })).toEqual(['phone: מספר טלפון לא תקין']);
  });

  it('requires first name, last name and password, in Hebrew', () => {
    expect(messagesFor({})).toEqual([
      'firstName: חובה שם פרטי',
      'lastName: חובה שם משפחה',
      'password: חובה לבחור סיסמה',
    ]);
    expect(messagesFor({ ...valid, firstName: '   ' })).toEqual(['firstName: חובה שם פרטי']);
  });
});
