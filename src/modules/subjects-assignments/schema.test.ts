import { createSubjectSchema, assignTeacherSchema } from './schema';

describe('assign teacher schema', () => {
  const subjectId = '64b000000000000000000010';
  const teacherId = '64b000000000000000000020';

  it('accepts a teacher or null to remove the assignment', () => {
    expect(assignTeacherSchema.safeParse({ subjectId, teacherId }).success).toBe(true);
    expect(assignTeacherSchema.safeParse({ subjectId, teacherId: null }).success).toBe(true);
  });

  it('requires both fields and valid ids', () => {
    expect(assignTeacherSchema.safeParse({ subjectId }).success).toBe(false);
    const parsed = assignTeacherSchema.safeParse({ subjectId: 'x', teacherId });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]).toMatchObject({
      path: ['subjectId'],
      message: 'מזהה מקצוע לא תקין',
    });
  });
});

describe('subject schemas', () => {
  it('trims and validates subject input', () => {
    expect(createSubjectSchema.parse({ name: ' מתמטיקה ', code: ' math ', grades: ['ז'] })).toEqual(
      { name: 'מתמטיקה', code: 'math', grades: ['ז'] },
    );
  });

  it('defaults missing grades to an empty list', () => {
    expect(createSubjectSchema.parse({ name: 'מתמטיקה', code: 'MATH' })).toEqual({
      name: 'מתמטיקה',
      code: 'MATH',
      grades: [],
    });
  });

  it('requires a subject name and code', () => {
    expect(createSubjectSchema.safeParse({ name: '', code: 'MATH', grades: ['ז'] }).success).toBe(
      false,
    );
    expect(createSubjectSchema.safeParse({ name: 'מתמטיקה', grades: [] }).success).toBe(false);
  });
});
