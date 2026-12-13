$code = @'
import { Router } from 'express';
import { Types } from 'mongoose';
import { authorize } from '../../middleware/authorize';
import { Institution } from '../../models';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';

const router = Router();

// GET /api/institutions/:id  (I03 · פרטי המוסד והגדרות)
// התשובה זהה לסכמה Institution בחוזה (openapi.yaml)
router.get(
  '/institutions/:id',
  authorize('I03', 'read'),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');
    // משתמש רואה רק את המוסד שלו
    if (id !== req.user!.institutionId) throw new AppError(404, 'NOT_FOUND', 'המוסד לא נמצא');

    const inst = await Institution.findById(id).lean();
    if (!inst) throw new AppError(404, 'NOT_FOUND', 'המוסד לא נמצא');

    res.json({
      id: String(inst._id),
      name: inst.name,
      type: inst.type,
      address: inst.address,
      phone: inst.phone,
      contactEmail: inst.contactEmail,
      activeYearId: inst.activeYearId ? String(inst.activeYearId) : undefined,
    });
  }),
);

// ===== ולידציה של גוף הבקשה ל-PUT (InstitutionDetailsInput בחוזה) =====
const PHONE_RE = /^[0-9+\- ]{7,20}$/; // כמו ה-pattern בחוזה
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/; // בדיקת אימייל בסיסית

interface InstitutionDetails {
  name: string;
  address?: string;
  phone?: string;
  contactEmail?: string;
}

// שדה טקסט אופציונלי: undefined אם לא נשלח, 400 אם לא טקסט או ארוך מדי
function optionalString(value: unknown, field: string, maxLength: number): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', `השדה ${field} חייב להיות טקסט`);
  }
  if (value.length > maxLength) {
    throw new AppError(400, 'VALIDATION_ERROR', `השדה ${field} ארוך מדי`);
  }
  return value;
}

function parseInstitutionDetails(body: unknown): InstitutionDetails {
  if (typeof body !== 'object' || body === null) {
    throw new AppError(400, 'VALIDATION_ERROR', 'גוף הבקשה לא תקין');
  }
  const b = body as { [key: string]: unknown };

  if (typeof b.name !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', 'שם המוסד הוא שדה חובה');
  }
  const name = b.name.trim();
  if (name.length < 2 || name.length > 100) {
    throw new AppError(400, 'VALIDATION_ERROR', 'שם המוסד חייב להיות באורך 2 עד 100 תווים');
  }

  const address = optionalString(b.address, 'כתובת', 200);
  const phone = optionalString(b.phone, 'טלפון', 20);
  const contactEmail = optionalString(b.contactEmail, 'אימייל', 254);

  if (phone !== undefined && !PHONE_RE.test(phone)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'מספר הטלפון לא תקין');
  }
  if (contactEmail !== undefined && !EMAIL_RE.test(contactEmail)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'כתובת האימייל לא תקינה');
  }

  return { name, address, phone, contactEmail };
}

// PUT /api/institutions/:id  (I03 · עדכון פרטי המוסד)
// 204 בלי body. 400 ולידציה, 403 אין הרשאה, 404 מוסד לא נמצא
router.put(
  '/institutions/:id',
  authorize('I03', 'write'),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');
    // משתמש מעדכן רק את המוסד שלו (כמו ב-GET)
    if (id !== req.user!.institutionId) throw new AppError(404, 'NOT_FOUND', 'המוסד לא נמצא');

    const data = parseInstitutionDetails(req.body);

    // PUT מחליף: שדה אופציונלי שלא נשלח נמחק מהמוסד
    const set: { [key: string]: string } = { name: data.name };
    const unset: { [key: string]: number } = {};
    for (const key of ['address', 'phone', 'contactEmail'] as const) {
      const value = data[key];
      if (value !== undefined) set[key] = value;
      else unset[key] = 1;
    }
    const update: { [key: string]: unknown } = { $set: set };
    if (Object.keys(unset).length > 0) update.$unset = unset;

    const result = await Institution.updateOne({ _id: id }, update);
    if (result.matchedCount === 0) throw new AppError(404, 'NOT_FOUND', 'המוסד לא נמצא');

    res.status(204).send();
  }),
);

export default router;
'@
[System.IO.File]:: WriteAllText((Join - Path(Get - Location) 'src\modules\institution-settings\routes.ts'), $code, (New - Object System.Text.UTF8Encoding $false))