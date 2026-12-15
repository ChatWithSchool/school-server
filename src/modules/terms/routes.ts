
import { Router } from 'express';
import { Types } from 'mongoose';
import { authorize } from '../../middleware/authorize';
import { validateBody } from '../../middleware/validate';
import { Institution } from '../../models';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { Term } from './model';
import { createTermSchema, type CreateTerm } from './schema';

const router = Router();

// GET /api/terms?yearId=...  (I03 · מחזורי הערכה)
// התשובה זהה לסכמה TermList בחוזה: { items: Term[] }
// פתוח לקריאה לכל משתמש מחובר: בורר המחצית ב-G02 וב-G08 צריך אותו, והמחציות אינן מידע רגיש.
// ההתחברות נבדקת ב-requireAuth שבראש הנתיבים המוגנים (app.ts).
router.get(
  '/terms',
  asyncHandler(async (req, res) => {
    const { yearId } = req.query;
    const filter: Record<string, unknown> = { institutionId: req.user!.institutionId };

    if (yearId !== undefined) {
      if (typeof yearId !== 'string' || !Types.ObjectId.isValid(yearId)) {
        throw new AppError(400, 'BAD_ID', 'מזהה שנת לימודים לא תקין');
      }
      filter.yearId = yearId;
    }

    const terms = await Term.find(filter).sort({ startDate: 1 }).lean();
    res.json({
      items: terms.map((t) => ({
        id: String(t._id),
        name: t.name,
        startDate: t.startDate,
        endDate: t.endDate,
        status: t.status,
      })),
    });
  }),
);

// POST /api/terms  (I03 · יצירת מחזור הערכה)
// 201 { id }. 400 ולידציה, 403 אין הרשאה, 404 אין שנה פעילה, 409 חפיפה או שם כפול.
// שם כפול באותה שנה מחזיר 409 DUPLICATE מהאינדקס הייחודי { yearId, name } במודל.
router.post(
  '/terms',
  authorize('I03', 'write'),
  validateBody(createTermSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as CreateTerm;
    // המוסד תמיד מהטוקן, לא מהגוף
    const institutionId = req.user!.institutionId;

    // ב-TermInput אין yearId: המחזור שייך לשנה הפעילה של המוסד
    const institution = await Institution.findById(institutionId).select('activeYearId').lean();
    if (!institution?.activeYearId) {
      throw new AppError(404, 'NOT_FOUND', 'לא הוגדרה שנת לימודים פעילה למוסד');
    }
    const yearId = institution.activeYearId;

    // חפיפה: מחזור קיים באותה שנה שמתחיל לפני שהחדש נגמר ונגמר אחרי שהחדש התחיל.
    // השוואת מחרוזות YYYY-MM-DD נכונה כי הפורמט מסודר לפי סדר הלוח.
    const overlapping = await Term.exists({
      institutionId,
      yearId,
      startDate: { $lte: body.endDate },
      endDate: { $gte: body.startDate },
    });
    if (overlapping) {
      throw new AppError(409, 'CONFLICT', 'התאריכים חופפים למחזור הערכה קיים באותה שנה');
    }

    const created = await Term.create({
      institutionId,
      yearId,
      name: body.name,
      startDate: body.startDate,
      endDate: body.endDate,
    });
    res.status(201).json({ id: String(created._id) });
  }),
);

export default router;
