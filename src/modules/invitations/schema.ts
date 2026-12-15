import { z } from 'zod';

/**
 * The password policy (v1), the same as the institution's policy for changing a password (A06)
 * and as `password` in the contract: 8 to 128 characters, at least one English letter and one digit.
 */
export const passwordSchema = z
  .string({ required_error: 'חובה לבחור סיסמה' })
  .min(8, 'הסיסמה צריכה להכיל לפחות 8 תווים')
  .max(128, 'הסיסמה ארוכה מדי (עד 128 תווים)')
  .regex(/[A-Za-z]/, 'הסיסמה צריכה להכיל לפחות אות אחת באנגלית')
  .regex(/\d/, 'הסיסמה צריכה להכיל לפחות ספרה אחת');

/** An empty phone field in the form means no phone. */
const optionalPhone = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  z
    .string()
    .trim()
    .regex(/^[0-9+\- ]{7,20}$/, 'מספר טלפון לא תקין')
    .optional(),
);

/** AcceptInviteRequest in the contract. */
export const acceptInviteSchema = z.object({
  firstName: z
    .string({ required_error: 'חובה שם פרטי' })
    .trim()
    .min(1, 'חובה שם פרטי')
    .max(50, 'השם הפרטי ארוך מדי'),
  lastName: z
    .string({ required_error: 'חובה שם משפחה' })
    .trim()
    .min(1, 'חובה שם משפחה')
    .max(50, 'שם המשפחה ארוך מדי'),
  phone: optionalPhone,
  password: passwordSchema,
});

export type AcceptInvite = z.infer<typeof acceptInviteSchema>;
