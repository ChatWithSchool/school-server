import { Router } from 'express';
import { Types } from 'mongoose';
import { authorize } from '../../middleware/authorize';
import { Assessment, Grade, GradeHistory, Student, Subject, User } from '../../models';
import { getScopedClassIds } from '../../services/scope';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';

const router = Router();

const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;

// GET /api/grades/:id/history (newest first)
// Read only: the history is written by G01 and cannot be edited or deleted.
router.get(
  '/grades/:id/history',
  authorize('G03', 'read'),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');
    const institutionId = req.user!.institutionId;

    const grade = await Grade.findOne({ _id: id, institutionId })
      .select('_id assessmentId studentId')
      .lean();
    if (!grade) throw new AppError(404, 'NOT_FOUND', 'הציון לא נמצא');
    const assessment = await Assessment.findOne({ _id: grade.assessmentId, institutionId })
      .select('classId subjectId')
      .lean();

    // a teacher sees only grades of her classes: decided by the assessment's class, not by the
    // student's current class (a student who moved keeps the grade in the class she took it in).
    // A grade of another class is 403 FORBIDDEN (server B guide: a record that is not yours).
    if (req.accessLevel === 'scoped') {
      const classIds = await getScopedClassIds(req.user!.id);
      const allowed =
        !!assessment && classIds.some((c) => String(c) === String(assessment.classId));
      if (!allowed) throw new AppError(403, 'FORBIDDEN', 'אין הרשאה לצפות בהיסטוריה של ציון זה');
    }

    const historyItems = await GradeHistory.find({ gradeId: grade._id, institutionId })
      .sort({ changedAt: -1, _id: -1 }) // _id breaks ties of the same millisecond
      .lean();

    // the names the screen shows; a name that is not found is left out, and the id is still there
    const [authors, student, subject] = await Promise.all([
      User.find({ _id: { $in: historyItems.map((entry) => entry.changedBy) }, institutionId })
        .select('firstName lastName')
        .lean(),
      Student.findOne({ _id: grade.studentId, institutionId }).select('firstName lastName').lean(),
      assessment &&
        Subject.findOne({ _id: assessment.subjectId, institutionId }).select('name').lean(),
    ]);
    const authorName = new Map(authors.map((u) => [String(u._id), fullName(u)]));

    const items = historyItems.map((entry) => ({
      id: String(entry._id),
      gradeId: String(entry.gradeId),
      studentId: String(entry.studentId),
      studentName: student ? fullName(student) : undefined,
      assessmentId: String(grade.assessmentId),
      subjectName: subject?.name,
      changedBy: String(entry.changedBy),
      changedByName: authorName.get(String(entry.changedBy)),
      oldScore: entry.previousGrade ?? null,
      newScore: entry.newGrade ?? null,
      reason: entry.changeReason ?? null,
      createdAt: (entry.changedAt ?? entry.createdAt).toISOString(),
    }));

    res.json({ items });
  }),
);

export default router;
