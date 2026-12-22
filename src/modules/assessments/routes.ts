import { Router, Request, Response } from 'express';
import mongoose, { Types } from 'mongoose';
import {
  AcademicYear,
  Assessment,
  Grade,
  SchoolClass,
  Student,
  Subject,
  TeachingAssignment,
} from '../../models';
import { authorize } from '../../middleware/authorize';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { parsePagination, toPage } from '../../utils/pagination';
import { getScopedClassIds } from '../../services/scope';
import { assessmentInputSchema, type AssessmentInput } from './schema';

const router = Router();

const MIN_REPRESENTATIVE = 5;

const round2 = (n: number) => Number(n.toFixed(2));

function calculateMedian(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? round2((sorted[mid - 1] + sorted[mid]) / 2)
    : round2(sorted[mid]);
}

function summarize(rawScores: Array<number | null | undefined>) {
  const scores = rawScores.filter((s): s is number => typeof s === 'number');
  const count = scores.length;
  if (count === 0) {
    return { count, average: null, median: null, stdDev: null, representative: false };
  }
  const sorted = [...scores].sort((a, b) => a - b);
  const avg = scores.reduce((a, b) => a + b, 0) / count;
  const variance = scores.reduce((a, s) => a + (s - avg) ** 2, 0) / count;
  return {
    count,
    average: round2(avg),
    median: calculateMedian(sorted),
    stdDev: round2(Math.sqrt(variance)),
    representative: count >= MIN_REPRESENTATIVE,
  };
}

/**
 * GET /api/assessments?page=1&size=25 (G04): the assessments, newest first, as AssessmentPage.
 * Management (full) sees the whole institution. A teacher (scoped) sees only her own assessments,
 * in her own classes. gradedCount = how many grades were entered (score not null).
 * POST and PUT (writing) are below.
 */
router.get(
  '/assessments',
  authorize('G04', 'read'),
  asyncHandler(async (req, res) => {
    const { page, size, skip } = parsePagination(req.query);
    const filter: Record<string, unknown> = { institutionId: req.user!.institutionId };
    if (req.accessLevel === 'scoped') {
      filter.classId = { $in: await getScopedClassIds(req.user!.id) };
      filter.teacherId = req.user!.id;
    }
    const [items, total] = await Promise.all([
      // date descending puts the assessments without a date (null) last
      Assessment.find(filter).sort({ date: -1, createdAt: -1 }).skip(skip).limit(size).lean(),
      Assessment.countDocuments(filter),
    ]);

    // one query for the graded count of every assessment on the page
    const counts = await Grade.aggregate<{ _id: unknown; n: number }>([
      { $match: { assessmentId: { $in: items.map((a) => a._id) }, score: { $ne: null } } },
      { $group: { _id: '$assessmentId', n: { $sum: 1 } } },
    ]);
    const graded = new Map(counts.map((c) => [String(c._id), c.n]));

    const mapped = items.map((a) => ({
      id: String(a._id),
      title: a.title,
      type: a.type,
      classId: String(a.classId),
      groupId: a.groupId ? String(a.groupId) : null,
      subjectId: String(a.subjectId),
      teacherId: String(a.teacherId),
      termId: a.termId ? String(a.termId) : null,
      date: a.date ?? null,
      ...(a.weight === undefined || a.weight === null ? {} : { weight: a.weight }),
      gradedCount: graded.get(String(a._id)) ?? 0,
    }));
    res.json(toPage(mapped, total, page, size));
  }),
);

// GET /api/assessments/:id/stats
router.get(
  '/assessments/:id/stats',
  authorize('G05', 'read'),
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) {
      throw new AppError(400, 'BAD_ID', 'מזהה מבחן לא תקין');
    }
    const institutionId = req.user!.institutionId;

    const assessment = await Assessment.findOne({ _id: id, institutionId }).lean();
    if (!assessment) {
      throw new AppError(404, 'NOT_FOUND', 'המבחן לא נמצא');
    }

    if (req.accessLevel === 'scoped') {
      const scopedClassIds = (await getScopedClassIds(req.user!.id)).map(String);
      if (!scopedClassIds.includes(String(assessment.classId))) {
        throw new AppError(403, 'FORBIDDEN', 'אין הרשאה למבחן זה');
      }
    }

    const grades = await Grade.find({ assessmentId: id, institutionId }).lean();

    res.json({
      assessmentId: id,
      ...summarize(grades.map((g) => g.score)),
    });
  }),
);

// GET /api/stats/compare?assessmentId=&subjectId=&classIds=&termId=
router.get(
  '/stats/compare',
  authorize('G05', 'read'),
  asyncHandler(async (req: Request, res: Response) => {
    const { assessmentId, subjectId, classIds, termId } = req.query;
    const institutionId = req.user!.institutionId;

    const idParams = { assessmentId, subjectId, termId };
    for (const [name, value] of Object.entries(idParams)) {
      if (value !== undefined && (typeof value !== 'string' || !Types.ObjectId.isValid(value))) {
        throw new AppError(400, 'BAD_ID', `פרמטר ${name} לא תקין`);
      }
    }

    let requestedClassIds: string[] | undefined;
    if (classIds !== undefined) {
      if (typeof classIds !== 'string') {
        throw new AppError(400, 'INVALID_QUERY', 'classIds לא תקין');
      }
      requestedClassIds = classIds.split(',').map((c) => c.trim());
      if (!requestedClassIds.every((c) => Types.ObjectId.isValid(c))) {
        throw new AppError(400, 'BAD_ID', 'מזהה כיתה לא תקין');
      }
    }

    if (req.accessLevel === 'scoped') {
      const scopedClassIds = (await getScopedClassIds(req.user!.id)).map(String);
      if (requestedClassIds) {
        if (!requestedClassIds.every((c) => scopedClassIds.includes(c))) {
          throw new AppError(403, 'FORBIDDEN', 'אין הרשאה לאחת הכיתות');
        }
      } else {
        requestedClassIds = scopedClassIds;
      }
    }

    if (requestedClassIds && requestedClassIds.length === 0) {
      res.json({ items: [] });
      return;
    }

    // שלב 1: המבחנים שעונים על הסינון (classId, subjectId, termId נמצאים ב-Assessment)
    const assessmentFilter: Record<string, unknown> = { institutionId };
    if (assessmentId) assessmentFilter._id = assessmentId;
    if (subjectId) assessmentFilter.subjectId = subjectId;
    if (termId) assessmentFilter.termId = termId;
    if (requestedClassIds) assessmentFilter.classId = { $in: requestedClassIds };

    const assessments = await Assessment.find(assessmentFilter).select('_id classId').lean();
    const classByAssessment = new Map(assessments.map((a) => [String(a._id), String(a.classId)]));

    // שלב 2: כל הציונים של אותם מבחנים, בשאילתה אחת
    const grades = await Grade.find({
      institutionId,
      assessmentId: { $in: assessments.map((a) => a._id) },
    }).lean();

    // שלב 3: קיבוץ לפי הכיתה של המבחן
    const byClass = new Map<string, Array<number | null | undefined>>();
    for (const g of grades) {
      const classId = classByAssessment.get(String(g.assessmentId));
      if (!classId) continue;
      if (!byClass.has(classId)) byClass.set(classId, []);
      byClass.get(classId)!.push(g.score);
    }

    const items = [...byClass.entries()].map(([classId, scores]) => {
      const s = summarize(scores);
      return {
        classId,
        average: s.average,
        median: s.median,
        studentCount: s.count,
        representative: s.representative,
      };
    });

    res.json({ items });
  }),
);

// ---------------------------------------------------------------------------------------------
// G04 · server B: POST /assessments and PUT /assessments/{id}
// ---------------------------------------------------------------------------------------------

const invalid = (field: string, message: string) =>
  new AppError(400, 'VALIDATION_ERROR', 'הנתונים שנשלחו אינם תקינים', [{ field, message }]);

/**
 * The term a date falls in, read straight from the `terms` collection (the Term model belongs to
 * the terms module, I03). No date, or a date outside every term: null.
 */
async function termOf(institutionId: string, date: string | null | undefined) {
  if (!date) return null;
  const term = await mongoose.connection.collection('terms').findOne(
    {
      institutionId: new Types.ObjectId(institutionId),
      startDate: { $lte: date },
      endDate: { $gte: date },
    },
    { projection: { _id: 1 } },
  );
  return term ? (term._id as Types.ObjectId) : null;
}

/**
 * Checks the class, subject and group (a group of the active year), and finds the teacher of the
 * assessment.
 * A teacher (scoped) only for a class and subject she teaches in the active year: else 403.
 * Management (full): the teacher assigned to that class and subject; none is a 400.
 */
async function resolveTarget(req: Request, body: AssessmentInput) {
  const institutionId = req.user!.institutionId;
  const year = await AcademicYear.findOne({ institutionId, status: 'active' }).lean();
  if (!year) throw new AppError(404, 'NOT_FOUND', 'לא נמצאה שנת לימודים פעילה');

  const [cls, subject, group] = await Promise.all([
    SchoolClass.exists({ _id: body.classId, institutionId }),
    Subject.exists({ _id: body.subjectId, institutionId }),
    body.groupId
      ? mongoose.connection.collection('groups').findOne(
          {
            _id: new Types.ObjectId(body.groupId),
            institutionId: new Types.ObjectId(institutionId),
            yearId: year._id,
          },
          { projection: { _id: 1 } },
        )
      : null,
  ]);
  if (!cls) throw new AppError(404, 'NOT_FOUND', 'הכיתה לא נמצאה');
  if (!subject) throw new AppError(404, 'NOT_FOUND', 'המקצוע לא נמצא');
  if (body.groupId && !group) throw invalid('groupId', 'הקבוצה לא נמצאה');

  const assignment = { institutionId, yearId: year._id, classId: body.classId };
  let teacherId: Types.ObjectId;
  if (req.accessLevel === 'scoped') {
    const teaches = await TeachingAssignment.exists({
      ...assignment,
      subjectId: body.subjectId,
      teacherId: req.user!.id,
    });
    if (!teaches) throw new AppError(403, 'FORBIDDEN', 'אי אפשר ליצור מבחן לכיתה שאינה שלך');
    teacherId = new Types.ObjectId(req.user!.id);
  } else {
    const ta = await TeachingAssignment.findOne({ ...assignment, subjectId: body.subjectId })
      .select('teacherId')
      .lean();
    if (!ta) throw invalid('subjectId', 'אין מורה משובץ לכיתה ולמקצוע האלה');
    teacherId = ta.teacherId as Types.ObjectId;
  }
  return { yearId: year._id, teacherId, termId: await termOf(institutionId, body.date) };
}

/**
 * An empty grade (score null) for every active student of the class, or of the group when the
 * assessment is for a group: G01 can enter grades at once, and G08 counts it as open.
 */
async function createEmptyGrades(
  institutionId: string,
  assessmentId: Types.ObjectId,
  body: AssessmentInput,
  updatedBy: string,
) {
  const filter: Record<string, unknown> = {
    institutionId,
    classId: body.classId,
    status: 'active',
    deletedAt: null,
  };
  if (body.groupId) {
    const members = await mongoose.connection
      .collection('group_members')
      .find({ groupId: new Types.ObjectId(body.groupId) }, { projection: { studentId: 1 } })
      .toArray();
    delete filter.classId;
    filter._id = { $in: members.map((m) => m.studentId) };
  }
  const students = await Student.find(filter).select('_id').lean();
  if (!students.length) return;
  await Grade.insertMany(
    students.map((s) => ({
      institutionId,
      assessmentId,
      studentId: s._id,
      score: null,
      updatedBy,
    })),
  );
}

/** POST /api/assessments (G04): creates an assessment, with an empty grade for each student. */
router.post(
  '/assessments',
  authorize('G04', 'write'),
  validateBody(assessmentInputSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as AssessmentInput;
    const institutionId = req.user!.institutionId;
    const target = await resolveTarget(req, body);
    const created = await Assessment.create({
      institutionId,
      ...target,
      classId: body.classId,
      groupId: body.groupId ?? null,
      subjectId: body.subjectId,
      title: body.title,
      type: body.type,
      date: body.date ?? null,
      weight: body.weight,
    });
    await createEmptyGrades(institutionId, created._id, body, req.user!.id);
    res.status(201).json({ id: String(created._id) });
  }),
);

/**
 * PUT /api/assessments/{id} (G04): edits an assessment; 204, no body. A teacher edits only her
 * own. After a grade was entered: the term and the weight stay (409, as in the contract), and so
 * do the class, the group and the subject, which the entered grades belong to.
 */
router.put(
  '/assessments/:id',
  authorize('G04', 'write'),
  validateBody(assessmentInputSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as AssessmentInput;
    const institutionId = req.user!.institutionId;
    const { id } = req.params;
    const found = Types.ObjectId.isValid(id)
      ? await Assessment.findOne({ _id: id, institutionId }).lean()
      : null;
    if (!found) throw new AppError(404, 'NOT_FOUND', 'המבחן לא נמצא');
    if (req.accessLevel === 'scoped' && String(found.teacherId) !== req.user!.id)
      throw new AppError(403, 'FORBIDDEN', 'אפשר לערוך רק מבחן שלך');

    const target = await resolveTarget(req, body);
    const same = (a: unknown, b: unknown) => String(a ?? null) === String(b ?? null);
    const moved =
      !same(found.classId, body.classId) ||
      !same(found.subjectId, body.subjectId) ||
      !same(found.groupId, body.groupId);

    const graded = await Grade.exists({ assessmentId: found._id, score: { $ne: null } });
    if (graded) {
      if (!same(found.termId, target.termId) || !same(found.weight, body.weight))
        throw new AppError(409, 'CONFLICT', 'כבר הוזנו ציונים: אי אפשר לשנות מחצית או משקל');
      if (moved)
        throw new AppError(
          409,
          'CONFLICT',
          'כבר הוזנו ציונים: אי אפשר להעביר את המבחן לכיתה, לקבוצה או למקצוע אחר',
        );
    }

    // weight is optional: a body without it clears it
    await Assessment.updateOne(
      { _id: found._id },
      {
        $set: {
          ...(moved ? { teacherId: target.teacherId } : {}),
          termId: target.termId,
          classId: body.classId,
          groupId: body.groupId ?? null,
          subjectId: body.subjectId,
          title: body.title,
          type: body.type,
          date: body.date ?? null,
          ...(body.weight === undefined ? {} : { weight: body.weight }),
        },
        ...(body.weight === undefined ? { $unset: { weight: 1 } } : {}),
      },
    );
    // no grade was entered: the empty grades follow the new class or group
    if (moved) {
      await Grade.deleteMany({ assessmentId: found._id });
      await createEmptyGrades(institutionId, found._id, body, req.user!.id);
    }
    res.status(204).end();
  }),
);

export default router;
