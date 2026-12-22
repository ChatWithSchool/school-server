import { Types } from 'mongoose';
import { z } from 'zod';

const objectId = (message: string) =>
  z.string({ required_error: message }).refine((v) => Types.ObjectId.isValid(v), message);

/**
 * AssessmentInput in the contract: the body of POST /assessments and PUT /assessments/{id}.
 * The server fills institutionId, yearId, teacherId and termId itself.
 */
export const assessmentInputSchema = z.object({
  title: z
    .string({ required_error: 'חובה שם (לפחות 2 תווים)' })
    .trim()
    .min(2, 'חובה שם (לפחות 2 תווים)')
    .max(80, 'השם ארוך מדי (עד 80 תווים)'),
  type: z.enum(['exam', 'quiz', 'assignment'], {
    errorMap: () => ({ message: 'חובה לבחור סוג' }),
  }),
  classId: objectId('חובה לבחור כיתה'),
  groupId: objectId('קבוצה לא תקינה').nullable().optional(),
  subjectId: objectId('חובה לבחור מקצוע'),
  // .date(): the shape YYYY-MM-DD and a day that exists
  date: z.string().date('תאריך לא תקין').nullable().optional(),
  weight: z
    .number({ invalid_type_error: 'משקל בין 0 ל-100' })
    .min(0, 'משקל בין 0 ל-100')
    .max(100, 'משקל בין 0 ל-100')
    .optional(),
});

export type AssessmentInput = z.infer<typeof assessmentInputSchema>;
