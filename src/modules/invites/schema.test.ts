import { createInviteSchema } from './schema';

const ID = '64b000000000000000000003';
const issues = (input: unknown) => {
  const r = createInviteSchema.safeParse(input);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};

describe('createInviteSchema', () => {
  it('accepts a teacher invite, normalizes the email and fills empty lists', () => {
    expect(createInviteSchema.parse({ email: ' Dana@School.Example ', role: 'teacher' })).toEqual({
      email: 'dana@school.example',
      role: 'teacher',
      classIds: [],
      studentIds: [],
    });
  });

  it('requires email and role, in Hebrew', () => {
    expect(issues({})).toEqual(['email: חובה אימייל', 'role: חובה לבחור תפקיד מהרשימה']);
    expect(issues({ email: 'not-an-email', role: 'teacher' })).toEqual([
      'email: כתובת אימייל לא תקינה',
    ]);
    expect(issues({ email: 'a@b.co', role: 'principal' })).toEqual([
      'role: חובה לבחור תפקיד מהרשימה',
    ]);
  });

  it('requires a child for a parent invite (A08)', () => {
    expect(issues({ email: 'p@school.example', role: 'parent' })).toEqual([
      'studentIds: הזמנת הורה דורשת קישור לילד אחד לפחות',
    ]);
    expect(issues({ email: 'p@school.example', role: 'parent', studentIds: [ID] })).toEqual([]);
  });

  it('rejects bad ids, too many items and a long message', () => {
    expect(issues({ email: 'a@b.co', role: 'teacher', classIds: ['x'] })).toEqual([
      'classIds.0: מזהה כיתה לא תקין',
    ]);
    expect(issues({ email: 'a@b.co', role: 'parent', studentIds: Array(11).fill(ID) })).toEqual([
      'studentIds: אפשר לקשר עד 10 ילדים',
    ]);
    expect(issues({ email: 'a@b.co', role: 'teacher', message: 'x'.repeat(501) })).toEqual([
      'message: ההודעה האישית ארוכה מדי (עד 500 תווים)',
    ]);
  });
});
