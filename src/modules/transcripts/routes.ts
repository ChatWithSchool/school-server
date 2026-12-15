import { Router } from 'express';
import { Types } from 'mongoose';
import { authorize } from '../../middleware/authorize';
import { Student } from '../../models';
import { getScopedClassIds } from '../../services/scope';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { Transcript } from './model';

const router = Router();

// GET /api/reports/transcript/:studentId?term=<termId>
// Returns the latest generated version of the student's report card for the term.
// Without `term`: the latest version of the most recently generated report card.
router.get(
  '/reports/transcript/:studentId',
  authorize('G07', 'read'),
  asyncHandler(async (req, res) => {
    const institutionId = req.user!.institutionId;
    const { studentId } = req.params;
    const term = req.query.term;
    if (!Types.ObjectId.isValid(studentId)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'מזהה תלמיד לא תקין');
    }
    if (term !== undefined && (typeof term !== 'string' || !Types.ObjectId.isValid(term))) {
      throw new AppError(400, 'VALIDATION_ERROR', 'מזהה מחצית לא תקין');
    }

    const student = await Student.findOne({ _id: studentId, institutionId, deletedAt: null })
      .select('_id classId')
      .lean();
    if (!student) throw new AppError(404, 'NOT_FOUND', 'התלמיד לא נמצא');

    // homeroom teachers see only the students of their own classes
    if (req.accessLevel === 'scoped') {
      const classIds = (await getScopedClassIds(req.user!.id)).map(String);
      if (!student.classId || !classIds.includes(String(student.classId))) {
        throw new AppError(403, 'FORBIDDEN', 'אין הרשאה לצפות בתעודה של תלמיד זה');
      }
    }

    const filter: Record<string, unknown> = { institutionId, studentId: student._id };
    if (term) filter.termId = new Types.ObjectId(term as string);
    const t = await Transcript.findOne(filter)
      .sort(term ? { version: -1 } : { createdAt: -1, version: -1 })
      .lean();
    if (!t) {
      throw new AppError(
        404,
        'NOT_FOUND',
        term ? 'לא הופקה תעודה לתלמיד במחצית זו' : 'לא הופקה עדיין תעודה לתלמיד',
      );
    }

    res.json({
      id: String(t._id),
      studentId: String(t.studentId),
      classId: String(t.classId),
      termId: String(t.termId),
      version: t.version,
      subjects: t.subjects.map((s) => ({
        subjectId: String(s.subjectId),
        finalScore: s.finalScore ?? null,
      })),
      homeroomNote: t.homeroomNote ?? null,
      generatedBy: String(t.generatedBy),
      createdAt: t.createdAt.toISOString(),
    });
  }),
);

export default router;
