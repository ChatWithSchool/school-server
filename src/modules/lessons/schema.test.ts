import { lessonInputSchema, validateLessonSchema } from './schema';

const ID = '64b000000000000000000001';
const valid = { classId: ID, subjectId: ID, teacherId: ID, dayOfWeek: 0, period: 1 };

describe('lessonInputSchema (LessonInput)', () => {
  it('accepts a valid lesson, with or without a group and a room', () => {
    expect(lessonInputSchema.safeParse(valid).success).toBe(true);
    expect(lessonInputSchema.safeParse({ ...valid, groupId: null, roomId: null }).success).toBe(
      true,
    );
    expect(lessonInputSchema.safeParse({ ...valid, groupId: ID, roomId: ID }).success).toBe(true);
  });

  it('rejects a missing required field', () => {
    for (const field of ['classId', 'subjectId', 'teacherId', 'dayOfWeek', 'period'] as const) {
      const body: Record<string, unknown> = { ...valid };
      delete body[field];
      const parsed = lessonInputSchema.safeParse(body);
      expect(parsed.success).toBe(false);
      if (!parsed.success) expect(parsed.error.issues[0].path).toEqual([field]);
    }
  });

  it('rejects an id that is not an ObjectId', () => {
    expect(lessonInputSchema.safeParse({ ...valid, classId: 'abc' }).success).toBe(false);
    expect(lessonInputSchema.safeParse({ ...valid, roomId: '' }).success).toBe(false);
  });

  it('keeps day and period in the contract ranges', () => {
    for (const dayOfWeek of [-1, 6, 1.5, '0']) {
      expect(lessonInputSchema.safeParse({ ...valid, dayOfWeek }).success).toBe(false);
    }
    for (const period of [0, 11, 2.5]) {
      expect(lessonInputSchema.safeParse({ ...valid, period }).success).toBe(false);
    }
    expect(lessonInputSchema.safeParse({ ...valid, dayOfWeek: 5, period: 10 }).success).toBe(true);
  });
});

describe('validateLessonSchema (ValidateLessonRequest)', () => {
  it('accepts an optional lessonId, and only a valid one', () => {
    expect(validateLessonSchema.safeParse(valid).success).toBe(true);
    expect(validateLessonSchema.safeParse({ ...valid, lessonId: ID }).success).toBe(true);
    expect(validateLessonSchema.safeParse({ ...valid, lessonId: 'x' }).success).toBe(false);
  });
});
