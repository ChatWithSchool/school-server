import { Router } from 'express';
import { Types } from 'mongoose';
import { authorize } from '../../middleware/authorize';
import { asyncHandler } from '../../utils/asyncHandler';
import { AppError } from '../../utils/AppError';
import { Student } from '../../models';

const router = Router();

// DELETE /api/students/{id}/guardians/{gid} (A08)
// gid הוא ה-userId של ההורה (אושר על ידי ראש הצוות)
// GET /api/students/{id} לא כאן: הוא שייך למסך S03 (PR #32)
router.delete(
  '/students/:id/guardians/:gid',
  authorize('A08', 'write'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const gid = String(req.params.gid);

    // 400: מזהה לא תקין (החוזה מגדיר 400 ל-DELETE)
    if (!Types.ObjectId.isValid(id) || !Types.ObjectId.isValid(gid)) {
      throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');
    }

    // 404: תלמיד לא קיים, או ממוסד אחר (הסינון לפי institutionId)
    const student = await Student.findOne({
      _id: new Types.ObjectId(id),
      institutionId: req.user!.institutionId,
      deletedAt: null,
    }).lean();

    if (!student) {
      throw new AppError(404, 'NOT_FOUND', 'התלמיד לא נמצא');
    }

    // הערה: אין כאן בדיקת scoped. ל-A08 יש גישה רק להנהלה ולמזכירות,
    // ושתיהן ברמת full (src/permissions/matrix.json)

    // מוחקים את ההורה מהמערך. matchedCount 0 = ההורה לא מקושר לתלמיד
    const guardianUserId = new Types.ObjectId(gid);
    const result = await Student.updateOne(
      { _id: student._id, 'guardians.userId': guardianUserId },
      { $pull: { guardians: { userId: guardianUserId } } },
    );

    if (result.matchedCount === 0) {
      throw new AppError(404, 'NOT_FOUND', 'ההורה לא מקושר לתלמיד');
    }

    res.status(204).send(); // לפי החוזה: 204 בלי body
  }),
);

export default router;