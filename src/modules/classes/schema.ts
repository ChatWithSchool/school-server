import { z } from 'zod';

export const createClassSchema = z.object({
  name: z.string().trim().min(2, 'חובה שם כיתה').max(80),
  grade: z.string().trim().min(1, 'חובה שכבה').max(20),
  homeroomTeacherId: z
    .string()
    .regex(/^[a-f\d]{24}$/i, 'מזהה המחנך אינו תקין')
    .optional(),
});

export const classListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().optional(),
  grade: z.string().trim().optional(),
  sort: z.enum(['name', '-name', 'grade', '-grade']).default('name'),
});

export type CreateClass = z.infer<typeof createClassSchema>;
