import { z } from 'zod';
import { DATE_ONLY } from '../../utils/dateOnly';

/** The staff roles in StaffUpdate.roles (openapi.yaml): no parent or student. */
export const STAFF_ROLES = [
  'management',
  'coordinator',
  'secretary',
  'homeroom',
  'teacher',
] as const;

/** The fields a teacher may change on her own card. Everything else is management only. */
export const SELF_FIELDS = ['firstName', 'lastName', 'phone'] as const;

// a real calendar day: 2026-02-30 has the right shape but does not exist
const isRealDay = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

/** StaffUpdate in openapi.yaml: PATCH /staff/{id}. At least one field. */
export const staffUpdateSchema = z
  .object({
    firstName: z.string().trim().min(1, 'חובה שם פרטי').max(50, 'השם הפרטי ארוך מדי'),
    lastName: z.string().trim().min(1, 'חובה שם משפחה').max(50, 'שם המשפחה ארוך מדי'),
    phone: z
      .string()
      .trim()
      .regex(/^[0-9+\- ]{7,20}$/, 'מספר טלפון לא תקין'),
    startDate: z
      .string()
      .regex(DATE_ONLY, 'תאריך בפורמט YYYY-MM-DD')
      .refine(isRealDay, 'התאריך לא קיים'),
    roles: z
      .array(z.enum(STAFF_ROLES))
      .min(1, 'יש לבחור לפחות תפקיד אחד')
      .max(5, 'אפשר לבחור עד 5 תפקידים')
      .refine((r) => new Set(r).size === r.length, 'תפקיד מופיע יותר מפעם אחת'),
    status: z.enum(['active', 'disabled']),
  })
  .partial()
  .refine((b) => Object.keys(b).length > 0, 'יש לשלוח לפחות שדה אחד');

export type StaffUpdate = z.infer<typeof staffUpdateSchema>;
