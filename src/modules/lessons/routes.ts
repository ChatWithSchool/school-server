import { Router } from 'express';
import mongoose, { Types } from 'mongoose';
import { AcademicYear, Institution, Lesson, Room, SchoolClass, User } from '../../models';
import { authorize } from '../../middleware/authorize';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { checkReferences, findConflicts, refuseConflicts } from './conflicts';
import {
  lessonInputSchema,
  validateLessonSchema,
  type LessonInput,
  type ValidateLessonInput,
} from './schema';

/**
 * Timetable editing (T02). Contract: openapi/openapi.yaml.
 *  - GET    /lessons?classId&teacherId&roomId  LessonList   (server A)
 *  - POST   /lessons            LessonInput           201 { id }       (server B)
 *  - POST   /lessons/validate   ValidateLessonRequest 200 LessonValidation (server B)
 *  - PUT    /lessons/{id}       LessonInput           204              (server B)
 *  - DELETE /lessons/{id}                             204              (server B)
 * Access: management and coordinator (full). No scoped roles on this screen.
 */
const router = Router();

const FILTERS = ['classId', 'teacherId', 'roomId'] as const;
type FilterKey = (typeof FILTERS)[number];

// GET /api/lessons?classId=...&teacherId=...&roomId=...
// The weekly lessons of the active school year, by day and period. Every filter is optional.
router.get(
  '/lessons',
  authorize('T02', 'read'),
  asyncHandler(async (req, res) => {
    const institutionId = new Types.ObjectId(req.user!.institutionId);

    // query filters: each one, when sent, must be a valid id
    const ids: Partial<Record<FilterKey, Types.ObjectId>> = {};
    for (const key of FILTERS) {
      const value = req.query[key];
      if (value === undefined || value === '') continue;
      if (typeof value !== 'string' || !Types.ObjectId.isValid(value)) {
        throw new AppError(400, 'BAD_ID', 'מזהה לא תקין', { field: key });
      }
      ids[key] = new Types.ObjectId(value);
    }

    // a class, teacher or room that is not in the user's institution: 404
    const [cls, teacher, room] = await Promise.all([
      ids.classId ? SchoolClass.exists({ _id: ids.classId, institutionId }) : true,
      ids.teacherId ? User.exists({ _id: ids.teacherId, institutionId }) : true,
      ids.roomId ? Room.exists({ _id: ids.roomId, institutionId }) : true,
    ]);
    if (!cls) throw new AppError(404, 'NOT_FOUND', 'הכיתה לא נמצאה');
    if (!teacher) throw new AppError(404, 'NOT_FOUND', 'המורה לא נמצא');
    if (!room) throw new AppError(404, 'NOT_FOUND', 'החדר לא נמצא');

    // the active school year, as in the schedule module (T04)
    const institution = await Institution.findById(institutionId).select('activeYearId').lean();
    const yearId =
      institution?.activeYearId ??
      (await AcademicYear.findOne({ institutionId, status: 'active' }).select('_id').lean())?._id;
    if (!yearId) {
      res.json({ items: [] });
      return;
    }

    const lessons = await Lesson.find({ institutionId, yearId, ...ids })
      .sort({ dayOfWeek: 1, period: 1, _id: 1 })
      .lean();

    res.json({
      items: lessons.map((l) => ({
        id: String(l._id),
        classId: String(l.classId),
        groupId: l.groupId ? String(l.groupId) : null,
        subjectId: String(l.subjectId),
        teacherId: String(l.teacherId),
        roomId: l.roomId ? String(l.roomId) : null,
        dayOfWeek: l.dayOfWeek,
        period: l.period,
      })),
    });
  }),
);

/** The lesson as stored: optional ids become null, the year comes from the class. */
const toDoc = (body: LessonInput, institutionId: Types.ObjectId, yearId: Types.ObjectId) => ({
  institutionId,
  yearId,
  classId: new Types.ObjectId(body.classId),
  groupId: body.groupId ? new Types.ObjectId(body.groupId) : null,
  subjectId: new Types.ObjectId(body.subjectId),
  teacherId: new Types.ObjectId(body.teacherId),
  roomId: body.roomId ? new Types.ObjectId(body.roomId) : null,
  dayOfWeek: body.dayOfWeek,
  period: body.period,
});

const lessonId = (id: string) => {
  if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');
  return new Types.ObjectId(id);
};

// POST /api/lessons/validate: checks a lesson before saving. Conflicts are an answer (200), not
// an error: the screen shows them and lets the user cancel.
router.post(
  '/lessons/validate',
  authorize('T02', 'write'),
  validateBody(validateLessonSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as ValidateLessonInput;
    const institutionId = new Types.ObjectId(req.user!.institutionId);
    const { yearId } = await checkReferences(institutionId, body);
    const conflicts = await findConflicts(institutionId, yearId, body, body.lessonId);
    res.json({ ok: conflicts.length === 0, conflicts });
  }),
);

// POST /api/lessons
router.post(
  '/lessons',
  authorize('T02', 'write'),
  validateBody(lessonInputSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as LessonInput;
    const institutionId = new Types.ObjectId(req.user!.institutionId);
    const { yearId } = await checkReferences(institutionId, body);
    refuseConflicts(await findConflicts(institutionId, yearId, body));
    const created = await Lesson.create(toDoc(body, institutionId, yearId));
    res.status(201).json({ id: String(created._id) });
  }),
);

// PUT /api/lessons/:id: replaces the whole lesson (the same LessonInput as POST)
router.put(
  '/lessons/:id',
  authorize('T02', 'write'),
  validateBody(lessonInputSchema),
  asyncHandler(async (req, res) => {
    const id = lessonId(req.params.id);
    const body = req.body as LessonInput;
    const institutionId = new Types.ObjectId(req.user!.institutionId);
    if (!(await Lesson.exists({ _id: id, institutionId }))) {
      throw new AppError(404, 'NOT_FOUND', 'השיעור לא נמצא');
    }
    const { yearId } = await checkReferences(institutionId, body);
    refuseConflicts(await findConflicts(institutionId, yearId, body, String(id)));
    await Lesson.updateOne(
      { _id: id, institutionId },
      { $set: toDoc(body, institutionId, yearId) },
    );
    res.status(204).end();
  }),
);

// DELETE /api/lessons/:id. Lessons have no deletedAt: the lesson is removed.
router.delete(
  '/lessons/:id',
  authorize('T02', 'write'),
  asyncHandler(async (req, res) => {
    const id = lessonId(req.params.id);
    const institutionId = new Types.ObjectId(req.user!.institutionId);
    const removed = await Lesson.findOneAndDelete({ _id: id, institutionId });
    if (!removed) throw new AppError(404, 'NOT_FOUND', 'השיעור לא נמצא');
    // the substitutions (T03) of the lesson go with it. The collection is reached directly: a
    // module may not import another module's model.
    await mongoose.connection
      .collection('lesson_substitutions')
      .deleteMany({ institutionId, lessonId: removed._id });
    res.status(204).end();
  }),
);

export default router;
