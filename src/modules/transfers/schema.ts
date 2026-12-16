import { z } from 'zod';
import { DATE_ONLY } from '../../utils/dateOnly';

/** DATE_ONLY checks the shape only, so 2026-02-31 needs this check too. */
const dayExists = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(day);
};

// StudentTransferRequest in the contract
export const studentTransferSchema = z.object({
  toClassId: z
    .string({ required_error: 'חובה לבחור כיתה חדשה' })
    .regex(/^[a-f\d]{24}$/i, 'מזהה כיתה לא תקין'),
  effectiveDate: z
    .string({ required_error: 'חובה לבחור תאריך תחולה' })
    .regex(DATE_ONLY, 'תאריך חייב להיות בפורמט YYYY-MM-DD')
    .refine(dayExists, 'תאריך לא קיים'),
  reason: z
    .string()
    .trim()
    .min(1, 'הסיבה ריקה')
    .max(500, 'הסיבה ארוכה מדי (עד 500 תווים)')
    .optional(),
  confirmGradeChange: z.boolean().default(false),
});

export type StudentTransfer = z.infer<typeof studentTransferSchema>;
