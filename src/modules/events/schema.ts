import { z } from 'zod';
import { DATE_ONLY } from '../../utils/dateOnly';

/** True when the day exists: 2026-02-31 and 2026-13-01 do not. */
function isRealDay(value: string): boolean {
  const date = new Date(`${value}T00:00:00Z`);
  // an invalid Date throws in toISOString, so it is checked first
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** A real calendar day, 'YYYY-MM-DD'. The regex checks the shape, isRealDay that the day exists. */
const day = z
  .string({ required_error: 'חובה לבחור תאריך' })
  .regex(DATE_ONLY, 'תאריך חייב להיות בפורמט YYYY-MM-DD')
  .refine(isRealDay, { message: 'התאריך אינו קיים' });

export const eventsQuerySchema = z
  .object({
    from: day.optional(),
    to: day.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    message: 'תאריך ההתחלה אחרי תאריך הסיום',
    path: ['to'],
  });

export type EventsQuery = z.infer<typeof eventsQuerySchema>;

// EventInput בחוזה (POST /events, PUT /events/{id})
export const eventInputSchema = z
  .object({
    title: z
      .string({ required_error: 'חובה כותרת (לפחות 2 תווים)' })
      .trim()
      .min(2, 'חובה כותרת (לפחות 2 תווים)')
      .max(120, 'הכותרת ארוכה מדי'),
    type: z.enum(['holiday', 'event', 'parents_day', 'vacation'], {
      errorMap: () => ({ message: 'חובה לבחור סוג אירוע' }),
    }),
    startDate: day,
    endDate: day,
    // empty or missing = the whole institution, so PUT without it clears the levels
    gradeLevels: z
      .array(z.string().trim().min(1, 'חובה שם שכבה'))
      .max(12, 'יותר מדי שכבות')
      .default([])
      .transform((levels) => [...new Set(levels)]),
  })
  .refine((e) => e.endDate >= e.startDate, {
    message: 'תאריך הסיום לא יכול להיות לפני תאריך ההתחלה',
    path: ['endDate'],
  });

export type EventInput = z.infer<typeof eventInputSchema>;
