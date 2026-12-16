import { Router } from 'express';
import { Types } from 'mongoose';
import { AcademicYear, Institution, Lesson, Room, SchoolClass, User } from '../../models';
import { authorize } from '../../middleware/authorize';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';

/**
 * Timetable editing (T02). Contract: openapi/openapi.yaml.
 *  - GET    /lessons?classId&teacherId&roomId  LessonList   (server A)
 *  - POST   /lessons, POST /lessons/validate,
 *    PUT    /lessons/{id}, DELETE /lessons/{id}              (server B)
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

export default router;
