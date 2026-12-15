
import { z } from 'zod';
import { DATE_ONLY } from '../../utils/dateOnly';

// תאריך בלי שעה נשמר כמחרוזת YYYY-MM-DD (כמו במודל). DATE_ONLY בודק רק את הצורה,
// ולכן הבדיקה השנייה מוודאת שהיום באמת קיים (לא 2026-02-30).
function isRealDay(value: string): boolean {
  if (!DATE_ONLY.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

const dateOnly = (label: string) =>
  z
    .string()
    .regex(DATE_ONLY, `${label} חייב להיות בפורמט YYYY-MM-DD`)
    .refine(isRealDay, `${label} אינו תאריך קיים`);

// ולידציה של POST /terms (TermInput בחוזה). אין כאן yearId: השנה נלקחת מהשנה הפעילה של המוסד.
// בדיקת חפיפה בין מחזורים דורשת את מסד הנתונים, ולכן היא נעשית ב-routes.ts.
export const createTermSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'חובה שם (לפחות 2 תווים)')
      .max(60, 'השם ארוך מדי (עד 60 תווים)'),
    startDate: dateOnly('תאריך ההתחלה'),
    endDate: dateOnly('תאריך הסיום'),
  })
  // השוואת מחרוזות YYYY-MM-DD מסודרת נכון לפי סדר הלוח
  .refine((t) => t.endDate > t.startDate, {
    message: 'תאריך הסיום חייב להיות אחרי תאריך ההתחלה',
    path: ['endDate'],
  });

export type CreateTerm = z.infer<typeof createTermSchema>;
