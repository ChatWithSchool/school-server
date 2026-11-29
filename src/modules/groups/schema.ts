import { z } from 'zod';

export const createGroupSchema = z.object({
  name: z.string().trim().min(2, 'חובה שם (לפחות 2 תווים)').max(80),
  type: z.enum(['study', 'special']).default('study'),
  gradeLevel: z.string().trim().min(1).max(20).nullable().optional(),
  subjectId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  teacherId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  classIds: z.array(z.string().regex(/^[a-f\d]{24}$/i)).optional(),
});
export const updateGroupSchema = createGroupSchema.partial();

export const groupListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().optional(),
  type: z.enum(['study', 'special']).optional(),
  gradeLevel: z.string().trim().optional(),
  sort: z.enum(['name', '-name', 'type']).default('name'),
});

export type CreateGroup = z.infer<typeof createGroupSchema>;
