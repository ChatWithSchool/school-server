import { Router } from 'express';
import { Types } from 'mongoose';
import { AcademicYear, Institution, Lesson, StaffProfile, TeachingAssignment, User } from '../../models';
import { authorize } from '../../middleware/authorize';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { toDateOnly } from '../../utils/dateOnly';

/**
 * Teacher profile (I05). Contract: openapi/openapi.yaml.
 *  - GET   /staff/{id}  StaffProfileDetail   (server A)
 *  - PATCH /staff/{id}  StaffUpdate          (server B)
 * `id` is the staff member's user id (the same id as in the I04 staff list).
 * Access: management sees every card; homeroom / teacher ("scoped") see only their own card.
 */
const router = Router();

// GET /api/staff/:id
// GET /staff/available (substitutions) is not caught here: the loader mounts modules in
// alphabetical order, so the substitutions router answers it first.
router.get(
  '/staff/:id',
  authorize('I05', 'read'),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');

    // "scoped": a teacher may open only her own card, not a colleague's
    if (req.accessLevel === 'scoped' && id !== req.user!.id) {
      throw new AppError(403, 'FORBIDDEN', 'אין הרשאה לפעולה זו');
    }

    const institutionId = new Types.ObjectId(req.user!.institutionId);
    const userId = new Types.ObjectId(id);

    const [user, profile] = await Promise.all([
      User.findOne({ _id: userId, institutionId }).lean(),
      StaffProfile.findOne({ userId, institutionId }).lean(),
    ]);
    // a user without a staff profile (a parent, a student) is not a staff member
    if (!user || !profile) throw new AppError(404, 'NOT_FOUND', 'איש הצוות לא נמצא');

    // the classes and subjects of the active school year, as assigned in I06. The year is found
    // as in schedule (T04) and GET /lessons (T02): Institution.activeYearId first, then status.
    const institution = await Institution.findById(institutionId).select('activeYearId').lean();
    const yearId =
      institution?.activeYearId ??
      (await AcademicYear.findOne({ institutionId, status: 'active' }).select('_id').lean())?._id;
    const yearFilter = { institutionId, teacherId: userId, yearId };

    const [assignments, lessons] = yearId
      ? await Promise.all([
          TeachingAssignment.find(yearFilter).lean(),
          Lesson.find(yearFilter).select('classId subjectId').lean(),
        ])
      : [[], []];

    // hours per week = the number of weekly lessons of this teacher in that class and subject
    const key = (classId: unknown, subjectId: unknown) => `${String(classId)}:${String(subjectId)}`;
    const hours = new Map<string, number>();
    for (const l of lessons) {
      const k = key(l.classId, l.subjectId);
      hours.set(k, (hours.get(k) ?? 0) + 1);
    }

    res.json({
      id: String(user._id),
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      phone: user.phone ?? null,
      roles: user.roles,
      status: user.status,
      startDate: profile.startDate ? toDateOnly(profile.startDate) : null,
      teaching: assignments.map((a) => ({
        subjectId: String(a.subjectId),
        classId: String(a.classId),
        hoursPerWeek: hours.get(key(a.classId, a.subjectId)) ?? 0,
      })),
    });
  }),
);

export default router;
