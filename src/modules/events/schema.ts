import { z } from 'zod';
import { DATE_ONLY } from '../../utils/dateOnly';

/** A real calendar day, 'YYYY-MM-DD'. The regex checks the shape, Date checks the day exists. */
const day = z
  .string()
  .regex(DATE_ONLY, 'תאריך חייב להיות בפורמט YYYY-MM-DD')
  .refine((value) => new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value, {
    message: 'התאריך אינו קיים',
  });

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
