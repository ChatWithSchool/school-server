import { z } from 'zod';

const ROLES = [
  'management',
  'coordinator',
  'secretary',
  'homeroom',
  'teacher',
  'parent',
  'student',
] as const;

/** UserUpdate in openapi.yaml: the new roles of the user. */
export const updateUserSchema = z.object({
  roles: z
    .array(z.enum(ROLES))
    .min(1, 'יש לבחור לפחות תפקיד אחד')
    .max(7, 'אפשר לבחור עד 7 תפקידים')
    .refine((r) => new Set(r).size === r.length, 'תפקיד מופיע יותר מפעם אחת'),
});

export type UpdateUser = z.infer<typeof updateUserSchema>;