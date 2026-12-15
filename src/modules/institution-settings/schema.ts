
import { z } from 'zod';

// ולידציה של גוף הבקשה ל-PUT /institutions/:id (InstitutionDetailsInput בחוזה).
// type ו-activeYearId אינם בגוף: zod מסיר שדות לא מוכרים, ולכן הם לעולם לא מגיעים ל-handler.

// שדה ריק בטופס הקליינט מגיע כ-'' (או רווחים בלבד). נתייחס אליו כאל "לא נשלח",
// כדי שריקון שדה בטופס ימחק אותו ב-$unset ולא יחזיר 400.
const emptyToUndefined = (value: unknown) =>
    typeof value === 'string' && value.trim() === '' ? undefined : value;

export const institutionDetailsSchema = z.object({
    name: z
        .string()
        .trim()
        .min(2, 'שם המוסד חייב להיות באורך 2 עד 100 תווים')
        .max(100, 'שם המוסד חייב להיות באורך 2 עד 100 תווים'),
    address: z.preprocess(
        emptyToUndefined,
        z.string().trim().max(200, 'הכתובת ארוכה מדי').optional(),
    ),
    phone: z.preprocess(
        emptyToUndefined,
        z
            .string()
            .trim()
            .regex(/^[0-9+\- ]{7,20}$/, 'מספר הטלפון לא תקין')
            .optional(),
    ),
    contactEmail: z.preprocess(
        emptyToUndefined,
        z
            .string()
            .trim()
            .email('כתובת האימייל לא תקינה')
            .max(254, 'כתובת האימייל ארוכה מדי')
            .optional(),
    ),
});

export type InstitutionDetails = z.infer<typeof institutionDetailsSchema>;
