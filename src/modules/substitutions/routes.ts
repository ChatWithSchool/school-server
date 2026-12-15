import { Router } from 'express';
import { Types } from 'mongoose';
import { authorize } from '../../middleware/authorize';
import { validateBody } from '../../middleware/validate';
import { Lesson, SchoolClass, SchoolEvent, StaffProfile, User } from '../../models';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { toDateOnly, weekday } from '../../utils/dateOnly';
import { getActiveYearId } from '../../utils/s04';
import { LessonSubstitution } from './model';
import { assignSubstituteSchema, type AssignSubstituteBody } from './schema';

/**
 * Routes of the substitutions module. It is shared by T06 (my day) and T03 (substitute teacher):
 * each screen adds its own routes here and imports the model from './model'.
 */

const router = Router();

// ---------------------------------------------------------------------------
// T06 · my day
// ---------------------------------------------------------------------------

// GET /api/me/today  ->  MyDay (see openapi.yaml). No query parameters, no pagination.
router.get(
  '/me/today',
  authorize('T06', 'read'), // 401 / 403 come from the permission matrix
  asyncHandler(async (req, res) => {
    const institutionId = req.user!.institutionId;
    const me = req.user!.id; // the User _id: it is the same value as Lesson.teacherId
    const date = toDateOnly(new Date()); // today in Israel, 'YYYY-MM-DD'

    // A school-wide day off (holiday or vacation that applies to every grade) shows a message, not an empty list.
    const dayOff = await SchoolEvent.findOne({
      institutionId,
      type: { $in: ['holiday', 'vacation'] },
      startDate: { $lte: date },
      endDate: { $gte: date },
      gradeLevels: { $size: 0 },
    }).lean();
    if (dayOff) {
      res.json({ date, isDayOff: true, dayOffTitle: dayOff.title, lessons: [] });
      return;
    }

    // only lessons of the active academic year
    const yearId = await getActiveYearId(institutionId);
    // no active year yet: nothing to teach today, the same as /schedule/template
    if (!yearId) {
      res.json({ date, isDayOff: false, dayOffTitle: null, lessons: [] });
      return;
    }

    // today's substitutions (one lesson has at most one substitute per day)
    const subs = await LessonSubstitution.find({ institutionId, date }).lean();
    const replacedAway = new Set(
      subs.filter((s) => String(s.absentTeacherId) === me).map((s) => String(s.lessonId)),
    );
    const covering = new Set(
      subs.filter((s) => String(s.substituteTeacherId) === me).map((s) => String(s.lessonId)),
    );

    // my own lessons today, plus lessons I cover today
    const lessons = await Lesson.find({
      institutionId,
      yearId,
      $or: [{ teacherId: me, dayOfWeek: weekday(date) }, { _id: { $in: [...covering] } }],
    })
      .sort({ period: 1 })
      .lean();

    // a vacation of some grades only: lessons of those classes do not happen today
    const gradeEvents = await SchoolEvent.find({
      institutionId,
      type: { $in: ['holiday', 'vacation'] },
      startDate: { $lte: date },
      endDate: { $gte: date },
      'gradeLevels.0': { $exists: true },
    })
      .select('title gradeLevels')
      .lean();
    const gradesOff = gradeEvents.flatMap((e) => e.gradeLevels ?? []);

    let classesOff = new Set<string>();
    if (gradesOff.length > 0) {
      const off = await SchoolClass.find({
        institutionId,
        _id: { $in: lessons.map((l) => l.classId) },
        grade: { $in: gradesOff },
      })
        .select('_id')
        .lean();
      classesOff = new Set(off.map((c) => String(c._id)));
    }

    const visible = lessons.filter(
      (l) =>
        !replacedAway.has(String(l._id)) && // someone else teaches it today
        !classesOff.has(String(l.classId)),
    );

    // all of today's lessons fall on a grade vacation: a day off message, not an empty list
    if (visible.length === 0 && classesOff.size > 0) {
      res.json({ date, isDayOff: true, dayOffTitle: gradeEvents[0].title, lessons: [] });
      return;
    }
    const mapped = visible.map((l) => ({
      lessonId: String(l._id),
      period: l.period,
      classId: String(l.classId),
      subjectId: String(l.subjectId),
      roomId: l.roomId ? String(l.roomId) : null,
      substituteTeacherId: covering.has(String(l._id)) ? me : null,
      // TODO: no source for a changed room in the schemas yet. Waiting for the team lead.
      roomChanged: false,
    }));

    res.json({ date, isDayOff: false, dayOffTitle: null, lessons: mapped });
  }),
);

// ---------------------------------------------------------------------------
// T03 · substitute teacher and available teachers
// ---------------------------------------------------------------------------

const DATE_FORMAT = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PERIOD = 10;
const LAST_SCHOOL_DAY = 5; // 0 = Sunday ... 5 = Friday (same as the Lesson model)

/** Reads date and slot from the query. Throws 400 when one is missing or invalid. */
function parseAvailabilityQuery(query: Record<string, unknown>) {
  const { date, slot } = query;

  if (typeof date !== 'string' || !DATE_FORMAT.test(date)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'יש לשלוח תאריך בפורמט YYYY-MM-DD');
  }
  const day = new Date(`${date}T00:00:00Z`);
  // rejects dates that do not exist, such as 2026-02-31
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date) {
    throw new AppError(400, 'VALIDATION_ERROR', 'התאריך שנשלח אינו תקין');
  }

  const period = typeof slot === 'string' ? Number(slot) : NaN;
  if (!Number.isInteger(period) || period < 1 || period > MAX_PERIOD) {
    throw new AppError(400, 'VALIDATION_ERROR', 'יש לשלוח מספר שיעור בין 1 ל-10');
  }

  // getUTCDay: 0 = Sunday, the same numbering as Lesson.dayOfWeek
  return { date, period, dayOfWeek: day.getUTCDay() };
}

// GET /api/staff/available?date=2026-10-18&slot=1
// The response matches the AvailableTeacherList schema in the contract (openapi.yaml): { items } without paging.
router.get(
  '/staff/available',
  authorize('T03', 'read'),
  asyncHandler(async (req, res) => {
    const institutionId = req.user!.institutionId;
    const { date, period, dayOfWeek } = parseAvailabilityQuery(req.query);

    // There are no lessons on Saturday, so nobody is "available" in a meaningful way.
    if (dayOfWeek > LAST_SCHOOL_DAY) {
      res.json({ items: [] });
      return;
    }

    const [dayLessons, daySubstitutions, profiles] = await Promise.all([
      Lesson.find({ institutionId, dayOfWeek }).select('teacherId period').lean(),
      LessonSubstitution.find({ institutionId, date })
        .select('lessonId substituteTeacherId')
        .lean(),
      StaffProfile.find({ institutionId }).select('userId subjectIds').lean(),
    ]);

    // Who is busy in this slot, and how many lessons each teacher has that day.
    const busy = new Set<string>();
    const lessonsCount = new Map<string, number>();
    const periodOfLesson = new Map<string, number>();
    for (const lesson of dayLessons) {
      const teacher = String(lesson.teacherId);
      lessonsCount.set(teacher, (lessonsCount.get(teacher) ?? 0) + 1);
      periodOfLesson.set(String(lesson._id), lesson.period);
      if (lesson.period === period) busy.add(teacher);
    }

    // A teacher who already substitutes in this slot on this date is busy too.
    for (const substitution of daySubstitutions) {
      if (periodOfLesson.get(String(substitution.lessonId)) === period) {
        busy.add(String(substitution.substituteTeacherId));
      }
    }

    const subjectsByUser = new Map<string, string[]>(
      profiles.map(
        (p) => [String(p.userId), (p.subjectIds ?? []).map(String)] as [string, string[]],
      ),
    );

    // Active teachers of this institution, found through their staff profile.
    const teachers = await User.find({
      _id: { $in: profiles.map((p) => p.userId) },
      institutionId,
      roles: 'teacher',
      status: 'active',
    })
      .select('firstName lastName')
      .lean();

    const items = teachers
      .filter((u) => !busy.has(String(u._id)))
      .sort(
        (a, b) =>
          a.lastName.localeCompare(b.lastName, 'he') ||
          a.firstName.localeCompare(b.firstName, 'he') ||
          String(a._id).localeCompare(String(b._id)),
      )
      .map((u) => ({
        teacherId: String(u._id),
        firstName: u.firstName,
        lastName: u.lastName,
        subjectIds: subjectsByUser.get(String(u._id)) ?? [],
        lessonsThatDay: lessonsCount.get(String(u._id)) ?? 0,
      }));

    res.json({ items });
  }),
);

/** True when the teacher has a lesson in this slot, or already substitutes in it on this date. */
async function isBusy(
  institutionId: string,
  yearId: Types.ObjectId,
  teacherId: string,
  date: string,
  dayOfWeek: number,
  period: number,
): Promise<boolean> {
  if (await Lesson.exists({ institutionId, yearId, teacherId, dayOfWeek, period })) return true;

  const substitutions = await LessonSubstitution.find({
    institutionId,
    date,
    substituteTeacherId: teacherId,
  })
    .select('lessonId')
    .lean();
  if (substitutions.length === 0) return false;

  const clash = await Lesson.exists({
    _id: { $in: substitutions.map((s) => s.lessonId) },
    institutionId,
    yearId,
    period,
  });
  return Boolean(clash);
}

// POST /api/lessons/:id/substitute  (T03 · ממלא מקום ומורים זמינים)
// A one-time substitute for one date. It does not change the permanent timetable.
router.post(
  '/lessons/:id/substitute',
  authorize('T03', 'write'),
  validateBody(assignSubstituteSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה השיעור אינו תקין');

    // institutionId and assignedBy come from the token, never from the body
    const institutionId = req.user!.institutionId;
    const { date, substituteTeacherId } = req.body as AssignSubstituteBody;

    // only a lesson of the active academic year can get a substitute
    const yearId = await getActiveYearId(institutionId);
    const lesson = yearId
      ? await Lesson.findOne({ _id: id, institutionId, yearId })
          .select('classId teacherId yearId dayOfWeek period')
          .lean()
      : null;
    if (!lesson) throw new AppError(404, 'NOT_FOUND', 'השיעור לא נמצא');

    if (weekday(date) !== lesson.dayOfWeek) {
      throw new AppError(400, 'VALIDATION_ERROR', 'התאריך אינו תואם ליום של השיעור');
    }
    if (substituteTeacherId === String(lesson.teacherId)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'לא ניתן לשבץ את המורה הנעדר כממלא מקום');
    }

    // the substitute must be an active teacher of this institution
    const [teacher, profile] = await Promise.all([
      User.exists({ _id: substituteTeacherId, institutionId, roles: 'teacher', status: 'active' }),
      StaffProfile.exists({ institutionId, userId: substituteTeacherId }),
    ]);
    if (!teacher || !profile) throw new AppError(404, 'NOT_FOUND', 'ממלא המקום לא נמצא');

    if (
      await isBusy(
        institutionId,
        lesson.yearId,
        substituteTeacherId,
        date,
        lesson.dayOfWeek,
        lesson.period,
      )
    ) {
      throw new AppError(409, 'CONFLICT', 'למורה שנבחר יש שיעור באותה שעה');
    }

    try {
      const created = await LessonSubstitution.create({
        institutionId,
        lessonId: lesson._id,
        date,
        absentTeacherId: lesson.teacherId, // the absence is recorded on the substitution itself
        substituteTeacherId,
        assignedBy: req.user!.id,
      });
      // 200 + LessonSubstitution, as the contract says
      res.status(200).json({
        id: String(created._id),
        lessonId: String(created.lessonId),
        date: created.date,
        absentTeacherId: String(created.absentTeacherId),
        substituteTeacherId: String(created.substituteTeacherId),
        assignedBy: String(created.assignedBy),
      });
    } catch (e) {
      // the unique index (lesson + date) also covers two requests arriving at once
      if ((e as { code?: number }).code === 11000) {
        throw new AppError(409, 'DUPLICATE', 'לשיעור כבר שובץ ממלא מקום בתאריך זה');
      }
      throw e;
    }
  }),
);

export default router;
