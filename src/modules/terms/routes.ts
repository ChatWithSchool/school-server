import { Router } from 'express';
import { Types } from 'mongoose';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { Term } from './model';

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

export default router;
