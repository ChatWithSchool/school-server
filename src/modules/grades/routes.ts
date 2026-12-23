import { Router, Request, Response } from 'express';
import { Types } from 'mongoose';
import { Student } from '../../models/student.model';
import { Assessment, Grade, GradeHistory, Subject, User } from '../../models';
import { GradeFeedback } from '../../models/gradeFeedback.model';
import { authorize } from '../../middleware/authorize';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { getScopedClassIds } from '../../services/scope';
import {
  gradesBulkSchema,
  gradeFeedbackSchema,
  type GradesBulk,
  type GradeFeedbackInput,
} from './schema';

const router = Router();

const round2 = (n: number) => Number(n.toFixed(2));

type GradeEntry = {
  gradeId: string;
  assessmentId: string;
  title: string;
  type: string;
  date: string | null;
  score: number;
  weight: number | null;
};

// הנחה: השוואת הציון האחרון לממוצע הקודמים. סף של 2 נקודות.
function calculateTrend(entries: GradeEntry[]): 'up' | 'down' | 'flat' {
  if (entries.length < 2) return 'flat';
  const last = entries[entries.length - 1].score;
  const previous = entries.slice(0, -1).map((e) => e.score);
  const prevAvg = previous.reduce((a, b) => a + b, 0) / previous.length;
  const diff = last - prevAvg;
  if (diff > 2) return 'up';
  if (diff < -2) return 'down';
  return 'flat';
}

// GET /api/assessments/:id/grades
router.get(
  '/assessments/:id/grades',
  authorize('G01', 'read'),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');

    const institutionId = req.user!.institutionId;

    // the assessment must exist in the user's institution
    const assessment = await Assessment.findOne({ _id: id, institutionId })
      .select('classId')
      .lean();
    if (!assessment) throw new AppError(404, 'NOT_FOUND', 'המבחן לא נמצא');

    // "scoped": a teacher sees only assessments of her own classes
    if (req.accessLevel === 'scoped') {
      const classIds = await getScopedClassIds(req.user!.id);
      const allowed = classIds.some((c) => String(c) === String(assessment.classId));
      if (!allowed) throw new AppError(404, 'NOT_FOUND', 'המבחן לא נמצא');
    }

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

// GET /api/students/:id/grades?term=
router.get(
  '/students/:id/grades',
  authorize('G02', 'read'),
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const termId = req.query.term;

    if (!Types.ObjectId.isValid(id)) {
      throw new AppError(400, 'BAD_ID', 'מזהה תלמיד לא תקין');
    }
    if (termId !== undefined && (typeof termId !== 'string' || !Types.ObjectId.isValid(termId))) {
      throw new AppError(400, 'BAD_ID', 'מזהה תקופה לא תקין');
    }

    const institutionId = req.user!.institutionId;

    const student = await Student.findOne({ _id: id, institutionId, deletedAt: null }).lean();
    if (!student) {
      throw new AppError(404, 'NOT_FOUND', 'התלמיד לא נמצא');
    }

    // הרשאות scoped: התלמיד עצמו, אפוטרופוס שלו, או כיתה שבטווח של המורה/המחנכת
    if (req.accessLevel === 'scoped') {
      const userId = req.user!.id;
      const isSelf = String(student.userId) === userId;
      const isGuardian = (student.guardians ?? []).some(
        (g) => g.userId && String(g.userId) === userId,
      );
      let inClassScope = false;
      if (!isSelf && !isGuardian && student.classId) {
        const scopedClassIds = (await getScopedClassIds(userId)).map(String);
        inClassScope = scopedClassIds.includes(String(student.classId));
      }
      if (!isSelf && !isGuardian && !inClassScope) {
        throw new AppError(403, 'FORBIDDEN', 'אין הרשאה לצפות בציוני תלמיד זה');
      }
    }

    // ציון ריק (null) מסוננים, לא מוחלפים ב-0
    const grades = await Grade.find({ institutionId, studentId: id }).lean();
    const graded = grades.filter((g) => typeof g.score === 'number');

    const assessmentFilter: Record<string, unknown> = {
      institutionId,
      _id: { $in: graded.map((g) => g.assessmentId) },
    };
    if (termId) assessmentFilter.termId = termId;
    const assessments = await Assessment.find(assessmentFilter).lean();
    const assessmentById = new Map(assessments.map((a) => [String(a._id), a]));

    const feedbackDocs = await GradeFeedback.find({
      institutionId,
      studentId: id,
      gradeId: { $in: graded.map((g) => g._id) },
    })
      .sort({ createdAt: 1 })
      .lean();

    // קיבוץ לפי מקצוע
    const bySubject = new Map<string, { entries: GradeEntry[]; gradeIds: Set<string> }>();
    for (const g of graded) {
      const a = assessmentById.get(String(g.assessmentId));
      if (!a) continue; // מבחן שלא עונה לסינון התקופה
      const key = String(a.subjectId);
      if (!bySubject.has(key)) bySubject.set(key, { entries: [], gradeIds: new Set() });
      const bucket = bySubject.get(key)!;
      bucket.gradeIds.add(String(g._id));
      bucket.entries.push({
        gradeId: String(g._id),
        assessmentId: String(a._id),
        title: a.title,
        type: a.type,
        date: a.date ?? null,
        score: g.score as number,
        weight: a.weight ?? null,
      });
    }

    // שמות: שאילתה אחת למקצועות ואחת לכותבי המשובים, מסוננות לפי המוסד.
    // לתלמיד ולהורה אין גישה ל-GET /subjects ול-GET /users, לכן השרת מצרף את השמות.
    const subjectIds = [...bySubject.keys()];
    const authorIds = [...new Set(feedbackDocs.map((f) => String(f.authorId)))];
    const [subjectDocs, authorDocs] = await Promise.all([
      subjectIds.length
        ? Subject.find({ _id: { $in: subjectIds }, institutionId }).select('name').lean()
        : [],
      authorIds.length
        ? User.find({ _id: { $in: authorIds }, institutionId })
            .select('firstName lastName')
            .lean()
        : [],
    ]);
    const subjectNameById = new Map(subjectDocs.map((s) => [String(s._id), s.name]));
    const authorNameById = new Map(
      authorDocs.map((u) => [String(u._id), `${u.firstName} ${u.lastName}`]),
    );

    const subjects = [...bySubject.entries()].map(([subjectId, { entries, gradeIds }]) => {
      entries.sort((x, y) => (x.date ?? '').localeCompare(y.date ?? ''));
      const average = round2(entries.reduce((s, e) => s + e.score, 0) / entries.length);
      return {
        subjectId,
        // שדה חובה בחוזה: מחרוזת ריקה אם המקצוע נמחק או לא במוסד
        subjectName: subjectNameById.get(subjectId) ?? '',
        average,
        trend: calculateTrend(entries),
        grades: entries,
        feedback: feedbackDocs
          .filter((f) => gradeIds.has(String(f.gradeId)))
          .map((f) => ({
            authorId: String(f.authorId),
            authorName: authorNameById.get(String(f.authorId)) ?? '',
            text: f.text,
            createdAt: f.createdAt,
          })),
      };
    });

    res.json({
      studentId: id,
      studentName: `${student.firstName} ${student.lastName}`,
      termId: termId ?? null,
      subjects,
    });
  }),
);

/**
 * The assessment a write (G01) is about. 404 when it is not in the user's institution; for a
 * "scoped" teacher, 403 FORBIDDEN when it belongs to a class that is not hers (server B guide,
 * step 4: writing outside your own data is 403).
 */
async function findAssessmentForWrite(req: Request, assessmentId: unknown) {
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
    if (!allowed) throw new AppError(403, 'FORBIDDEN', 'אין הרשאה לכתוב ציונים לכיתה זו');
  }
  return assessment;
}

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
    const assessment = await findAssessmentForWrite(req, id);

    // 2. every student must be an active student of the assessment's class.
    // 400 with a detail per cell (and not 404), so the client can mark the row.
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
    const existing = await Grade.find({
      institutionId,
      assessmentId: id,
      studentId: { $in: studentIds },
    })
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
            // institutionId is in the filter, so an upsert also stores it on a new grade
            filter: {
              institutionId: oid(institutionId),
              assessmentId: oid(id),
              studentId: oid(item.studentId),
            },
            update: { $set: { score: item.score, updatedBy: oid(req.user!.id) } },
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
    await findAssessmentForWrite(req, grade.assessmentId);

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
