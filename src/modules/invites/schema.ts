import { Types } from 'mongoose';
import { z } from 'zod';
import { ROLE_KEYS } from '../../permissions';

const objectId = (message: string) =>
  z.string().refine((v) => Types.ObjectId.isValid(v), { message });

/** InviteInput in the contract. */
export const createInviteSchema = z
  .object({
    email: z
      .string({ required_error: 'חובה אימייל' })
      .trim()
      .toLowerCase()
      .email('כתובת אימייל לא תקינה')
      .max(254, 'כתובת האימייל ארוכה מדי'),
    role: z.enum(ROLE_KEYS, {
      errorMap: () => ({ message: 'חובה לבחור תפקיד מהרשימה' }),
    }),
    classIds: z.array(objectId('מזהה כיתה לא תקין')).max(50, 'אפשר לבחור עד 50 כיתות').default([]),
    studentIds: z
      .array(objectId('מזהה תלמיד לא תקין'))
      .max(10, 'אפשר לקשר עד 10 ילדים')
      .default([]),
    message: z.string().trim().max(500, 'ההודעה האישית ארוכה מדי (עד 500 תווים)').optional(),
  })
  .superRefine((v, ctx) => {
    // a parent invite needs a link to a child (A08)
    if (v.role === 'parent' && v.studentIds.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['studentIds'],
        message: 'הזמנת הורה דורשת קישור לילד אחד לפחות',
      });
    }
  });

export type CreateInvite = z.infer<typeof createInviteSchema>;
