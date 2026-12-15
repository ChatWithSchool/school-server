import { Router } from 'express';
import { Types } from 'mongoose';
import { authorize } from '../../middleware/authorize';
import { validateBody } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { AppError } from '../../utils/AppError';
import { isValidIsraeliId } from '../../utils/israeliId';
import { parsePagination, toPage } from '../../utils/pagination';
import { SchoolClass, Student } from '../../models';
import { getScopedClassIds } from '../../services/scope';
import { studentInputSchema, type StudentInput } from './schema';
import {
  buildStudentUpdate,
  findUnknownGuardianUserIds,
  removeGuardianUserIds,
} from './studentUpdate';

const router = Router();

const DUPLICATE_NATIONAL_ID = 'תלמיד עם תעודת זהות זו כבר קיים במוסד';

// GET /api/students/check-duplicate?nationalId=...
// להשאיר לפני GET /students/:id, אחרת "check-duplicate" ייתפס כ-id
router.get(
  '/students/check-duplicate',
  authorize('S02', 'read'),
  asyncHandler(async (req, res) => {
    const nationalId =
      typeof req.query.nationalId === 'string' ? req.query.nationalId.trim() : '';

    if (!isValidIsraeliId(nationalId)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'תעודת זהות לא תקינה');
    }

    const existing = await Student.findOne({
      institutionId: req.user!.institutionId,
      nationalId,
    })
      .select('_id')
      .lean();

    res.json({
      duplicate: Boolean(existing),
      studentId: existing ? String(existing._id) : null,
    });
  }),
);

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0591-\u05C7]/g, '')
    .replace(/[-־–—]/g, '')
    .trim();
}

// GET /api/students?q=&class=&status=&page=1&size=25
router.get(
  '/students',
  authorize('S01', 'read'),
  asyncHandler(async (req, res) => {
    const classParam = typeof req.query.class === 'string' ? req.query.class.trim() : '';

    // class שאינו מזהה תקין: 400 במקום CastError ו-500
    if (classParam && !Types.ObjectId.isValid(classParam)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'מזהה כיתה לא תקין');
    }

    const { page, size, skip } = parsePagination(req.query);

    const filter: Record<string, unknown> = {
      institutionId: req.user!.institutionId,
      deletedAt: null,
    };

    const allowedClassIds =
      req.accessLevel === 'scoped' ? (await getScopedClassIds(req.user!.id)).map(String) : null;

    if (classParam) {
      // מורה ביקשה כיתה שאינה שלה: תוצאה ריקה
      if (allowedClassIds && !allowedClassIds.includes(classParam)) {
        res.json(toPage([], 0, page, size));
        return;
      }
      filter.classId = new Types.ObjectId(classParam);
    } else if (allowedClassIds) {
      filter.classId = { $in: allowedClassIds.map((id) => new Types.ObjectId(id)) };
    }

    // status: מחוץ לחוזה, חלק מ-v1-lite
    const statusParam = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    if (statusParam === 'active' || statusParam === 'inactive') {
      filter.status = statusParam;
    }

    const qParam = typeof req.query.q === 'string' ? normalizeSearchText(req.query.q) : '';
    if (qParam) {
      const pattern = new RegExp(escapeRegex(qParam), 'i');
      filter.$or = [{ firstName: pattern }, { lastName: pattern }, { nationalId: pattern }];
    }

    const [items, total] = await Promise.all([
      Student.find(filter).sort({ lastName: 1, firstName: 1 }).skip(skip).limit(size).lean(),
      Student.countDocuments(filter),
    ]);

    // רק שדות שמופיעים בסכמת Student בחוזה
    const mapped = items.map((s) => ({
      id: String(s._id),
      firstName: s.firstName,
      lastName: s.lastName,
      nationalId: s.nationalId,
      classId: s.classId ? String(s.classId) : null,
      status: s.status,
    }));

    res.json(toPage(mapped, total, page, size));
  }),
);

// ---------- סרבר ב': כתיבה (S02) ----------

// הכיתה חייבת להיות של המוסד של המשתמש. כיתה של מוסד אחר פשוט "לא נמצאת"
async function ensureClassInInstitution(classId: string, institutionId: string) {
  const exists = await SchoolClass.exists({ _id: classId, institutionId });
  if (!exists) throw new AppError(404, 'NOT_FOUND', 'הכיתה לא נמצאה');
}

// ת"ז יחידה במוסד (בעריכה, בלי התלמיד עצמו)
async function ensureUniqueNationalId(
  nationalId: string,
  institutionId: string,
  excludeId?: string,
) {
  const filter: Record<string, unknown> = { institutionId, nationalId };
  if (excludeId) filter._id = { $ne: excludeId };
  if (await Student.exists(filter)) {
    throw new AppError(400, 'VALIDATION_ERROR', DUPLICATE_NATIONAL_ID);
  }
}

// שגיאת אינדקס ייחודי של MongoDB (שתי בקשות עם אותה ת"ז באותו רגע)
function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: number }).code === 11000;
}

// POST /api/students
router.post(
  '/students',
  authorize('S02', 'write'),
  validateBody(studentInputSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as StudentInput;
    const institutionId = req.user!.institutionId;

    await ensureClassInInstitution(body.classId, institutionId);
    await ensureUniqueNationalId(body.nationalId, institutionId);

    try {
      // institutionId תמיד מהטוקן, אף פעם לא מהגוף.
      // userId של הורים לא נשמר מכאן: הקישור להורה נעשה ב-A08.
      const created = await Student.create({
        ...body,
        guardians: removeGuardianUserIds(body.guardians),
        birthDate: body.birthDate ? new Date(body.birthDate) : undefined,
        institutionId,
      });
      res.status(201).json({ id: String(created._id) });
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        throw new AppError(400, 'VALIDATION_ERROR', DUPLICATE_NATIONAL_ID);
      }
      throw err;
    }
  }),
);

// PUT /api/students/:id
// PUT מחליף את כל השדות, ולכן הגוף הוא אותה סכמה כמו ב-POST (StudentInput בחוזה)
router.put(
  '/students/:id',
  authorize('S02', 'write'),
  validateBody(studentInputSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');

    const body = req.body as StudentInput;
    const institutionId = req.user!.institutionId;
    // תלמיד של מוסד אחר, או שנמחק (מחיקה רכה), "לא נמצא"
    const studentFilter = { _id: id, institutionId, deletedAt: null };

    // 1. התלמיד הקיים, כדי לבדוק את ההורים שכבר מקושרים אליו
    const existing = await Student.findOne(studentFilter).select('guardians').lean();
    if (!existing) throw new AppError(404, 'NOT_FOUND', 'התלמיד לא נמצא');

    // 2. userId מותר רק להורה שכבר מקושר לתלמיד הזה (קישור חדש נעשה ב-A08)
    const unknownIndexes = findUnknownGuardianUserIds(body.guardians, existing.guardians ?? []);
    if (unknownIndexes.length > 0) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'אי אפשר לקשר הורה מהטופס. הקישור נעשה במסך קישור הורה',
        unknownIndexes.map((index) => ({
          field: `guardians.${index}.userId`,
          message: 'ההורה לא מקושר לתלמיד הזה',
        })),
      );
    }

    // 3. כיתה במוסד, ות"ז יחידה
    await ensureClassInInstitution(body.classId, institutionId);
    await ensureUniqueNationalId(body.nationalId, institutionId, id);

    // 4. העדכון: $set לשדות עם ערך, $unset לשדות רשות שלא נשלחו
    try {
      const updated = await Student.findOneAndUpdate(studentFilter, buildStudentUpdate(body), {
        new: true,
      });
      if (!updated) throw new AppError(404, 'NOT_FOUND', 'התלמיד לא נמצא');
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        throw new AppError(400, 'VALIDATION_ERROR', DUPLICATE_NATIONAL_ID);
      }
      throw err;
    }

    res.status(204).end();
  }),
);

export default router;