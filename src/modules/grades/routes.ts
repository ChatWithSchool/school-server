import { Router, type Request } from 'express';
import { Types } from 'mongoose';
import { authorize } from '../../middleware/authorize';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { getScopedClassIds } from '../../services/scope';
import { Grade, GradeFeedback, GradeHistory, Assessment, Student } from '../../models';
import {
  gradesBulkSchema,
  gradeFeedbackSchema,
  type GradesBulk,
  type GradeFeedbackInput,
} from './schema';

const router = Router();

/**
 * The assessment, when it exists in the user's institution and (for a "scoped" teacher) belongs
 * to one of her classes. Otherwise 404, so a teacher cannot learn about other classes' assessments.
 */
async function findAssessmentInScope(req: Request, assessmentId: unknown) {
  const assessment = await Assessment.findOne({
    _id: assessmentId,
    institutionId: req.user!.institutionId,
  })
    .select('classId')
    .lean();
  if (!assessment) throw new AppError(404, 'NOT_FOUND', 'המבחן לא נמצא');

  if (req.accessLevel === 'scoped') {
    const classIds = await getScopedClassIds(req.user!.id);
    const allowed = classIds.some((c) => String(c) === String(assessment.classId));
    if (!allowed) throw new AppError(404, 'NOT_FOUND', 'המבחן לא נמצא');
  }
  return assessment;
}

// GET /api/assessments/:id/grades
router.get(
  '/assessments/:id/grades',
  authorize('G01', 'read'),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');

    const institutionId = req.user!.institutionId;
    await findAssessmentInScope(req, id);

    const grades = await Grade.find({ assessmentId: id, institutionId })
      .sort({ studentId: 1 })
      .lean();

    const items = grades.map((g) => ({
      id: String(g._id),
      assessmentId: String(g.assessmentId),
      studentId: String(g.studentId),
      score: g.score ?? null,
      updatedBy: String(g.updatedBy),
      updatedAt: g.updatedAt,
    }));

    res.json({ items });
  }),
);

// PUT /api/assessments/:id/grades/bulk
// Autosave of the table: only the cells that changed are written. A change to an existing grade
// (not null) is written to the history (G03). null clears a grade and is different from 0.
router.put(
  '/assessments/:id/grades/bulk',
  authorize('G01', 'write'),
  validateBody(gradesBulkSchema),
  asyncHandler(async (req, res) => {
    // 1. skeleton: id, body, assessment in scope
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');
    const { items } = req.body as GradesBulk;
    const institutionId = req.user!.institutionId;
    const assessment = await findAssessmentInScope(req, id);

    // 2. every student must be an active student of the assessment's class
    const studentIds = items.map((i) => i.studentId);
    const students = await Student.find({
      _id: { $in: studentIds },
      institutionId,
      classId: assessment.classId,
      deletedAt: null,
    })
      .select('_id')
      .lean();
    const known = new Set(students.map((s) => String(s._id)));
    const unknown = items.flatMap((item, i) =>
      known.has(item.studentId)
        ? []
        : [{ field: `items.${i}.studentId`, message: 'התלמיד לא שייך לכיתה של המבחן' }],
    );
    if (unknown.length) {
      throw new AppError(400, 'VALIDATION_ERROR', 'הנתונים שנשלחו אינם תקינים', unknown);
    }

    // 3. write only what changed; an empty cell that was never entered is not stored
    const existing = await Grade.find({ assessmentId: id, studentId: { $in: studentIds } })
      .select('_id studentId score')
      .lean();
    const byStudent = new Map(existing.map((g) => [String(g.studentId), g]));
    const changed = items.filter((item) => {
      const prev = byStudent.get(item.studentId);
      return prev ? (prev.score ?? null) !== item.score : item.score !== null;
    });

    if (changed.length) {
      const oid = (v: string) => new Types.ObjectId(v);
      await Grade.bulkWrite(
        changed.map((item) => ({
          updateOne: {
            filter: { assessmentId: oid(id), studentId: oid(item.studentId) },
            update: {
              $set: { score: item.score, updatedBy: oid(req.user!.id) },
              $setOnInsert: { institutionId: oid(institutionId) },
            },
            upsert: true,
          },
        })),
      );

      // 4. history (G03): only a change of a grade that had a value
      const history = changed.flatMap((item) => {
        const prev = byStudent.get(item.studentId);
        if (!prev || prev.score === null || prev.score === undefined) return [];
        return [
          {
            institutionId,
            gradeId: prev._id,
            studentId: item.studentId,
            changedBy: req.user!.id,
            previousGrade: prev.score,
            newGrade: item.score,
          },
        ];
      });
      if (history.length) await GradeHistory.insertMany(history);
    }

    res.status(204).end();
  }),
);

// POST /api/grades/:id/feedback
router.post(
  '/grades/:id/feedback',
  authorize('G01', 'write'),
  validateBody(gradeFeedbackSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');
    const { text } = req.body as GradeFeedbackInput;
    const institutionId = req.user!.institutionId;

    const grade = await Grade.findOne({ _id: id, institutionId })
      .select('assessmentId studentId')
      .lean();
    if (!grade) throw new AppError(404, 'NOT_FOUND', 'הציון לא נמצא');
    // the grade's assessment decides whether this teacher may write feedback on it
    await findAssessmentInScope(req, grade.assessmentId);

    const created = await GradeFeedback.create({
      institutionId,
      gradeId: grade._id,
      studentId: grade.studentId,
      text,
      authorId: req.user!.id,
    });
    res.status(201).json({ id: String(created._id) });
  }),
);

export default router;
