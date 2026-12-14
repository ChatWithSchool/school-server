import { z } from 'zod';

export const createLessonSchema = z.object({
  name: z.string().trim().min(2, 'חובה שם (לפחות 2 תווים)').max(80),
});
export const updateLessonSchema = createLessonSchema.partial();

export type CreateLesson = z.infer<typeof createLessonSchema>;
