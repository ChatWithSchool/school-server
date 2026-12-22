import { Types } from 'mongoose';
import { z } from 'zod';

export const createSubjectSchema = z.object({
  name: z.string().trim().min(2, 'שם המקצוע חייב להכיל לפחות 2 תווים').max(80),
  code: z.string().trim().min(2, 'קוד המקצוע חייב להכיל לפחות 2 תווים').max(12),
  grades: z.array(z.string().trim().min(1)).default([]),
});

export type CreateSubject = z.infer<typeof createSubjectSchema>;

const objectId = (message: string) =>
  z.string().refine((value) => Types.ObjectId.isValid(value), message);

/** One cell of the matrix (AssignTeacherRequest): the teacher of a subject in a class. */
export const assignTeacherSchema = z.object({
  subjectId: objectId('מזהה מקצוע לא תקין'),
  /** null removes the assignment of the subject in the class */
  teacherId: objectId('מזהה מורה לא תקין').nullable(),
});

export type AssignTeacher = z.infer<typeof assignTeacherSchema>;
