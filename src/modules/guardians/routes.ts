import { Router } from 'express';
import { Types } from 'mongoose';
import { authorize } from '../../middleware/authorize';
import { asyncHandler } from '../../utils/asyncHandler';
import { AppError } from '../../utils/AppError';
import { Student } from '../../models';
import { getScopedClassIds } from '../../services/scope';

const router = Router();

const OBJECT_ID_RE = /^[a-f\d]{24}$/i;

// DELETE /api/students/{id}/guardians/{gid} (A08)
// ההנחה: gid הוא userId של ההורה (ממתין לאישור ראש הצוות)
// GET /api/students/{id} לא כאן: הוא שייך למסך S03 (PR #32)
router.delete(
  '/students/:id/guardians/:gid',
  authorize('A08', 'write'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const gid = String(req.params.gid);

    // 400: מזהה לא תקין (החוזה מגדיר 400 ל-DELETE)
    if (!OBJECT_ID_RE.test(id) || !OBJECT_ID_RE.test(gid)) {
      throw new AppError(400, 'BAD_ID', 'Invalid id');
    }

    // 404: תלמיד לא קיים, או ממוסד אחר (הסינון לפי institutionId)
    const student = await Student.findOne({
      _id: new Types.ObjectId(id),
      institutionId: req.user!.institutionId,
      deletedAt: null,
    }).lean();

    if (!student) {
      throw new AppError(404, 'NOT_FOUND', 'Student not found');
    }

    // 403: משתמש עם גישה מוגבלת (scoped) לכיתות שלו בלבד
    if (req.accessLevel === 'scoped') {
      const allowed = (await getScopedClassIds(req.user!.id)).map(String);
      if (!student.classId || !allowed.includes(String(student.classId))) {
        throw new AppError(403, 'FORBIDDEN', 'No access to this student');
      }
    }

    // מוחקים את ההורה מהמערך. matchedCount 0 = ההורה לא מקושר לתלמיד
    const guardianUserId = new Types.ObjectId(gid);
    const result = await Student.updateOne(
      { _id: student._id, 'guardians.userId': guardianUserId },
      { $pull: { guardians: { userId: guardianUserId } } },
    );

    if (result.matchedCount === 0) {
      throw new AppError(404, 'NOT_FOUND', 'Guardian not found');
    }

    res.status(204).send(); // לפי החוזה: 204 בלי body
  }),
);

export default router;
