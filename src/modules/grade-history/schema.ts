import { z } from 'zod';

/** Query of GET /grades/:id/history. order: desc = newest first (default), asc = oldest first. */
export const gradeHistoryQuerySchema = z.object({
  order: z
    .enum(['asc', 'desc'], { errorMap: () => ({ message: 'המיון חייב להיות asc או desc' }) })
    .default('desc'),
});

export type GradeHistoryQuery = z.infer<typeof gradeHistoryQuerySchema>;
