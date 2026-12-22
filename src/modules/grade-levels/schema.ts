import { z } from 'zod';
import { DATE_ONLY } from '../../utils/dateOnly';

// The contract has no upper limits here. These only stop a request from creating thousands of classes.
const MAX_LEVELS = 20;
const MAX_CLASSES_PER_LEVEL = 50;

/** The shape is YYYY-MM-DD and the day exists (2026-02-30 does not). */
function isRealDay(day: string): boolean {
  if (!DATE_ONLY.test(day)) return false;
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

const dateOnly = (required: string) =>
  z.string({ required_error: required }).refine(isRealDay, 'תאריך לא תקין');

// InstitutionInput בחוזה (POST /institutions)
export const createInstitutionSchema = z
  .object({
    name: z
      .string({ required_error: 'חובה שם מוסד' })
      .trim()
      .min(2, 'חובה שם מוסד (לפחות 2 תווים)')
      .max(100, 'שם המוסד ארוך מדי'),
    type: z.enum(['elementary', 'middle', 'high', 'mixed'], {
      errorMap: () => ({ message: 'חובה לבחור סוג מוסד' }),
    }),
    yearName: z
      .string({ required_error: 'חובה שנת לימודים' })
      .trim()
      .min(2, 'חובה שנת לימודים (לפחות 2 תווים)')
      .max(30, 'שם שנת הלימודים ארוך מדי'),
    yearStartDate: dateOnly('חובה תאריך התחלה'),
    yearEndDate: dateOnly('חובה תאריך סיום'),
  })
  // YYYY-MM-DD strings sort like dates
  .refine((b) => b.yearEndDate > b.yearStartDate, {
    message: 'תאריך הסיום חייב להיות אחרי תאריך ההתחלה',
    path: ['yearEndDate'],
  });

const gradeLevelSchema = z
  .object({
    name: z
      .string({ required_error: 'חובה שם שכבה' })
      .trim()
      .min(1, 'חובה שם שכבה')
      .max(20, 'שם השכבה ארוך מדי'),
    // the grade number (א=1 ... יב=12), whatever the institution type
    order: z
      .number({
        required_error: 'חובה מיקום שכבה',
        invalid_type_error: 'מיקום השכבה חייב להיות מספר',
      })
      .int('מיקום השכבה חייב להיות מספר שלם')
      .min(1, 'מיקום השכבה חייב להיות בין 1 ל-12')
      .max(12, 'מיקום השכבה חייב להיות בין 1 ל-12'),
    classCount: z
      .number({
        required_error: 'חובה מספר כיתות',
        invalid_type_error: 'מספר הכיתות חייב להיות מספר',
      })
      .int('מספר הכיתות חייב להיות מספר שלם')
      .min(1, 'לפחות כיתה אחת')
      .max(MAX_CLASSES_PER_LEVEL, 'יותר מדי כיתות בשכבה'),
    classNames: z
      .array(z.string().trim().min(1, 'חובה שם כיתה').max(80, 'שם הכיתה ארוך מדי'))
      .optional(),
  })
  .refine((level) => !level.classNames || level.classNames.length === level.classCount, {
    message: 'מספר השמות חייב להיות זהה למספר הכיתות',
    path: ['classNames'],
  });

/** The class names of a level: the edited names, or automatic ones (ז1, ז2...). */
export function classNamesOf(level: z.infer<typeof gradeLevelSchema>): string[] {
  return (
    level.classNames ??
    Array.from({ length: level.classCount }, (_, index) => `${level.name}${index + 1}`)
  );
}

// גוף הבקשה של POST /institutions/{id}/structure בחוזה
export const createStructureSchema = z
  .object({
    gradeLevels: z
      .array(gradeLevelSchema, { required_error: 'חובה לבחור שכבה אחת לפחות' })
      .min(1, 'חובה לבחור שכבה אחת לפחות')
      .max(MAX_LEVELS, 'יותר מדי שכבות'),
  })
  .superRefine(({ gradeLevels }, ctx) => {
    const levelNames = new Set<string>();
    const classNames = new Set<string>();
    gradeLevels.forEach((level, i) => {
      if (levelNames.has(level.name)) {
        ctx.addIssue({
          code: 'custom',
          message: `השכבה ${level.name} מופיעה יותר מפעם אחת`,
          path: ['gradeLevels', i, 'name'],
        });
        return; // its automatic class names repeat too: one message is enough
      }
      levelNames.add(level.name);
      for (const name of classNamesOf(level)) {
        if (classNames.has(name)) {
          ctx.addIssue({
            code: 'custom',
            message: `שם הכיתה ${name} מופיע יותר מפעם אחת`,
            path: ['gradeLevels', i, 'classNames'],
          });
        }
        classNames.add(name);
      }
    });
  });

export type CreateInstitution = z.infer<typeof createInstitutionSchema>;
export type CreateStructure = z.infer<typeof createStructureSchema>;
