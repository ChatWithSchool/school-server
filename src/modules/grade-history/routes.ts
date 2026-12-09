import { Router } from 'express';
import { Types } from 'mongoose';
import { authorize } from '../../middleware/authorize';
import { Assessment, Grade, GradeHistory } from '../../models';
import { getScopedClassIds } from '../../services/scope';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';

const router = Router();

// GET /api/grades/:id/history (newest first)
// Read only: the history is written by G01 and cannot be edited or deleted.
router.get(
  '/grades/:id/history',
  authorize('G03', 'read'),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');
    const institutionId = req.user!.institutionId;

    const grade = await Grade.findOne({ _id: id, institutionId }).select('_id assessmentId').lean();
    if (!grade) throw new AppError(404, 'NOT_FOUND', 'הציון לא נמצא');

    // a teacher sees only grades of her classes: decided by the assessment's class, not by the
    // student's current class (a student who moved keeps the grade in the class she took it in).
    // A grade of another class is 403 FORBIDDEN (server B guide: a record that is not yours).
    if (req.accessLevel === 'scoped') {
      const [classIds, assessment] = await Promise.all([
        getScopedClassIds(req.user!.id),
        Assessment.findOne({ _id: grade.assessmentId, institutionId }).select('classId').lean(),
      ]);
      const allowed =
        !!assessment && classIds.some((c) => String(c) === String(assessment.classId));
      if (!allowed) throw new AppError(403, 'FORBIDDEN', 'אין הרשאה לצפות בהיסטוריה של ציון זה');
    }

    const historyItems = await GradeHistory.find({ gradeId: grade._id, institutionId })
      .sort({ changedAt: -1, _id: -1 }) // _id breaks ties of the same millisecond
      .lean();

    const items = historyItems.map((entry) => ({
      id: String(entry._id),
      gradeId: String(entry.gradeId),
      studentId: String(entry.studentId),
      assessmentId: String(grade.assessmentId),
      changedBy: String(entry.changedBy),
      oldScore: entry.previousGrade ?? null,
      newScore: entry.newGrade ?? null,
      reason: entry.changeReason ?? null,
      createdAt: (entry.changedAt ?? entry.createdAt).toISOString(),
    }));

    res.json({ items });
  }),
);

export default router;
