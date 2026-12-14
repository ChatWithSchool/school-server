import { z } from 'zod';
import { addDays, DATE_ONLY } from '../../utils/dateOnly';

const OBJECT_ID = /^[a-f\d]{24}$/i;

/** Body of POST /lessons/:id/substitute. The lesson id comes from the path, never from the body. */
export const assignSubstituteSchema = z.object({
  date: z
    .string({ required_error: 'חובה תאריך' })
    // a day that does not exist (2026-02-31) rolls over to March, so it does not round-trip
    .refine(
      (d) => DATE_ONLY.test(d) && addDays(d, 0) === d,
      'התאריך חייב להיות תאריך קיים בפורמט YYYY-MM-DD',
    ),
  substituteTeacherId: z
    .string({ required_error: 'חובה לבחור ממלא מקום' })
    .regex(OBJECT_ID, 'מזהה ממלא המקום אינו תקין'),
});

export type AssignSubstituteBody = z.infer<typeof assignSubstituteSchema>;
