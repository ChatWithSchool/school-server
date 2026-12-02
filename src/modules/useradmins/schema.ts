import { z } from 'zod';

export const createUseradminSchema = z.object({
  name: z.string().trim().min(2, 'חובה שם (לפחות 2 תווים)').max(80),
});
export const updateUseradminSchema = createUseradminSchema.partial();

export type CreateUseradmin = z.infer<typeof createUseradminSchema>;
