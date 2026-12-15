import { z } from 'zod';
import { isValidIsraeliId } from '../../utils/israeliId';

const OBJECT_ID = /^[a-fA-F0-9]{24}$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
// טלפון ישראלי, למשל 050-1234567 או 02-1234567 (רווחים לא נחשבים)
const PHONE = /^0\d{1,2}-?\d{3}-?\d{4}$/;

// שדה טקסט אופציונלי: מחרוזת ריקה נחשבת כאילו לא נשלח
const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);

// Guardian בחוזה: name חובה, השאר אופציונליים
export const guardianSchema = z.object({
  name: z.string().trim().min(1, 'חובה שם הורה').max(120, 'שם ההורה ארוך מדי'),
  relation: z.preprocess(emptyToUndefined, z.string().trim().max(40, 'הקרבה ארוכה מדי').optional()),
  phone: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .trim()
      .refine((value) => PHONE.test(value.replace(/\s/g, '')), 'מספר טלפון אינו תקין')
      .optional(),
  ),
  email: z.preprocess(
    emptyToUndefined,
    z.string().trim().email('כתובת אימייל אינה תקינה').optional(),
  ),
  userId: z.string().regex(OBJECT_ID, 'מזהה משתמש לא תקין').optional(),
});

// StudentInput בחוזה: גוף ה-POST וה-PUT
export const studentInputSchema = z.object({
  firstName: z.string().trim().min(1, 'חובה שם פרטי').max(60, 'השם הפרטי ארוך מדי'),
  lastName: z.string().trim().min(1, 'חובה שם משפחה').max(60, 'שם המשפחה ארוך מדי'),
  nationalId: z.string().trim().refine(isValidIsraeliId, 'תעודת זהות אינה תקינה'),
  birthDate: z.preprocess(
    emptyToUndefined,
    z.string().regex(DATE_ONLY, 'תאריך בפורמט YYYY-MM-DD').optional(),
  ),
  classId: z.string().regex(OBJECT_ID, 'חובה לבחור כיתה'),
  guardians: z.array(guardianSchema).max(10, 'יותר מדי הורים').default([]),
  address: z.preprocess(emptyToUndefined, z.string().trim().max(200, 'הכתובת ארוכה מדי').optional()),
  notes: z.preprocess(emptyToUndefined, z.string().trim().max(2000, 'ההערות ארוכות מדי').optional()),
  tags: z.array(z.string().trim().min(1).max(40, 'התגית ארוכה מדי')).max(20, 'יותר מדי תגיות').default([]),
});

export type StudentInput = z.infer<typeof studentInputSchema>;