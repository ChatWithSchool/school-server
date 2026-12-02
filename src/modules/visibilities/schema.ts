import { z } from 'zod';

export const createVisibilitySchema = z.object({
  name: z.string().trim().min(2, 'חובה שם (לפחות 2 תווים)').max(80),
});
export const updateVisibilitySchema = createVisibilitySchema.partial();

export type CreateVisibility = z.infer<typeof createVisibilitySchema>;
