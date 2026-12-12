import { z } from 'zod';

// מנרמלים לאותיות קטנות: כך ההשוואה מול String(_id) ובדיקת הכפולים עובדות גם למזהה באותיות גדולות
const objectId = z
  .string()
  .regex(/^[a-f\d]{24}$/i, 'מזהה לא תקין')
  .transform((id) => id.toLowerCase());

/** POST /students/bulk — לפי StudentBulkRequest בחוזה */
export const studentBulkSchema = z
  .object({
    action: z.enum(['assignClass', 'addTag']),
    studentIds: z
      .array(objectId)
      .min(1, 'יש לבחור לפחות תלמיד אחד')
      .max(1000, 'אפשר עד 1000 תלמידים בפעולה אחת')
      .refine((ids) => new Set(ids).size === ids.length, 'תלמיד מופיע יותר מפעם אחת'),
    classId: objectId.optional(),
    tag: z.string().trim().min(1).max(30).optional(),
    confirmed: z.boolean().default(false),
  })
  .superRefine((body, ctx) => {
    if (body.action === 'assignClass' && !body.classId) {
      ctx.addIssue({ code: 'custom', path: ['classId'], message: 'חובה לבחור כיתה' });
    }
    if (body.action === 'addTag' && !body.tag) {
      ctx.addIssue({ code: 'custom', path: ['tag'], message: 'חובה לכתוב תגית' });
    }
    if (body.studentIds.length > 200 && !body.confirmed) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirmed'],
        message: 'פעולה על יותר מ-200 תלמידים דורשת אישור נוסף',
      });
    }
  });

export type StudentBulk = z.infer<typeof studentBulkSchema>;
