
import { Router } from 'express';
import { Types } from 'mongoose';
import { authorize } from '../../middleware/authorize';
import { validateBody } from '../../middleware/validate';
import { Institution } from '../../models';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { institutionDetailsSchema, type InstitutionDetails } from './schema';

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

// PUT /api/institutions/:id  (I03 · עדכון פרטי המוסד)
// 204 בלי body. 400 ולידציה, 403 אין הרשאה, 404 מוסד לא נמצא.
// הסדר: authorize ואז validateBody, כדי ש-400 יגיע עם details לפי שדה כמו בשאר השרת.
router.put(
  '/institutions/:id',
  authorize('I03', 'write'),
  validateBody(institutionDetailsSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');
    // משתמש מעדכן רק את המוסד שלו (כמו ב-GET)
    if (id !== req.user!.institutionId) throw new AppError(404, 'NOT_FOUND', 'המוסד לא נמצא');

    // req.body כבר עבר ולידציה ונוקה (trim, '' הפך ל-undefined, שדות זרים הוסרו)
    const data = req.body as InstitutionDetails;

    // PUT מחליף: שדה אופציונלי שלא נשלח נמחק מהמוסד.
    // ההחלפה חלה רק על address, phone ו-contactEmail. type ו-activeYearId לא נוגעים בהם.
    const set: { [key: string]: string } = { name: data.name };
    const unset: { [key: string]: number } = {};
    for (const key of ['address', 'phone', 'contactEmail'] as const) {
      const value = data[key];
      if (value !== undefined) set[key] = value;
      else unset[key] = 1;
    }
    const update: { [key: string]: unknown } = { $set: set };
    if (Object.keys(unset).length > 0) update.$unset = unset;

    const updated = await Institution.findOneAndUpdate({ _id: id }, update);
    if (!updated) throw new AppError(404, 'NOT_FOUND', 'המוסד לא נמצא');

    res.status(204).send();
  }),
);

export default router;
