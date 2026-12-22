import { z } from 'zod';

const objectId = (message: string) => z.string().regex(/^[a-f\d]{24}$/i, message);

// LessonInput in the contract: the body of POST /lessons and PUT /lessons/{id}
export const lessonInputSchema = z.object({
  classId: objectId('חובה לבחור כיתה'),
  /** null or missing = the whole class */
  groupId: objectId('קבוצה לא תקינה').nullable().optional(),
  subjectId: objectId('חובה לבחור מקצוע'),
  teacherId: objectId('חובה לבחור מורה'),
  /** null or missing = no room */
  roomId: objectId('חדר לא תקין').nullable().optional(),
  dayOfWeek: z
    .number({ invalid_type_error: 'יום בין ראשון לשישי', required_error: 'יום בין ראשון לשישי' })
    .int('יום בין ראשון לשישי')
    .min(0, 'יום בין ראשון לשישי')
    .max(5, 'יום בין ראשון לשישי'),
  period: z
    .number({
      invalid_type_error: 'מספר שיעור בין 1 ל-10',
      required_error: 'מספר שיעור בין 1 ל-10',
    })
    .int('מספר שיעור בין 1 ל-10')
    .min(1, 'מספר שיעור בין 1 ל-10')
    .max(10, 'מספר שיעור בין 1 ל-10'),
});

// ValidateLessonRequest in the contract: LessonInput, plus the id of the lesson being edited so it
// is not checked against itself
export const validateLessonSchema = lessonInputSchema.extend({
  lessonId: objectId('מזהה שיעור לא תקין').optional(),
});

export type LessonInput = z.infer<typeof lessonInputSchema>;
export type ValidateLessonInput = z.infer<typeof validateLessonSchema>;
