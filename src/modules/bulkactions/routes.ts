import { Router } from 'express';
import { authorize } from '../../middleware/authorize';
import { validateBody } from '../../middleware/validate';
import { SchoolClass, Student } from '../../models';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { studentBulkSchema, type StudentBulk } from './schema';

const router = Router();

// POST /api/students/bulk — פעולה אחת על כמה תלמידים (S10). כישלון חלקי לא מבטל הצלחות.
router.post(
  '/students/bulk',
  authorize('S10', 'write'),
  validateBody(studentBulkSchema),
  asyncHandler(async (req, res) => {
    const institutionId = req.user!.institutionId;
    const { action, studentIds, classId, tag } = req.body as StudentBulk;

    if (action === 'assignClass') {
      const schoolClass = await SchoolClass.findOne({ _id: classId, institutionId })
        .select('_id')
        .lean();
      if (!schoolClass) throw new AppError(404, 'NOT_FOUND', 'הכיתה לא נמצאה');
    }

    // רק תלמידים של המוסד, שלא נמחקו
    const found = await Student.find({ _id: { $in: studentIds }, institutionId, deletedAt: null })
      .select('_id')
      .lean();
    const foundIds = new Set(found.map((s) => String(s._id)));
    const failed = studentIds
      .filter((id) => !foundIds.has(id))
      .map((studentId) => ({ studentId, message: 'התלמיד לא נמצא' }));

    const update = action === 'assignClass' ? { $set: { classId } } : { $addToSet: { tags: tag } };
    await Student.updateMany({ _id: { $in: [...foundIds] }, institutionId }, update);

    res.json({ succeeded: foundIds.size, failed });
  }),
);

export default router;
