import { z } from 'zod';

export const createTeacherprofileSchema = z.object({
  name: z.string().trim().min(2, 'חובה שם (לפחות 2 תווים)').max(80),
});
export const updateTeacherprofileSchema = createTeacherprofileSchema.partial();

export type CreateTeacherprofile = z.infer<typeof createTeacherprofileSchema>;
