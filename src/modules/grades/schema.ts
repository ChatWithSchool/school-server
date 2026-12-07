import { Types } from 'mongoose';
import { z } from 'zod';

const objectId = z.string().refine((v) => Types.ObjectId.isValid(v), 'מזהה לא תקין');

/**
 * One cell of the table. The error path is `items.<index>.score`, so the client can mark the
 * exact cell. null = clear the grade (not entered), which is different from 0.
 */
const gradeItemSchema = z.object({
  studentId: objectId,
  score: z
    .number({ invalid_type_error: 'הציון חייב להיות מספר' })
    .min(0, 'הציון חייב להיות בין 0 ל-100')
    .max(100, 'הציון חייב להיות בין 0 ל-100')
    .nullable(),
});

// GradesBulkRequest in the contract
export const gradesBulkSchema = z.object({
  items: z
    .array(gradeItemSchema)
    .min(1, 'חובה לפחות ציון אחד')
    .max(60, 'אפשר לשמור עד 60 ציונים בבת אחת')
    .superRefine((items, ctx) => {
      const seen = new Set<string>();
      items.forEach((item, i) => {
        if (seen.has(item.studentId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [i, 'studentId'],
            message: 'התלמיד מופיע יותר מפעם אחת',
          });
        }
        seen.add(item.studentId);
      });
    }),
});

// GradeFeedbackInput in the contract
export const gradeFeedbackSchema = z.object({
  text: z
    .string({ required_error: 'חובה טקסט משוב' })
    .trim()
    .min(1, 'חובה טקסט משוב')
    .max(1000, 'המשוב ארוך מדי (עד 1000 תווים)'),
});

export type GradesBulk = z.infer<typeof gradesBulkSchema>;
export type GradeFeedbackInput = z.infer<typeof gradeFeedbackSchema>;
