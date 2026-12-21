import { Router } from 'express';
import { Types } from 'mongoose';
import {
  AcademicYear,
  Institution,
  Lesson,
  StaffProfile,
  TeachingAssignment,
  User,
} from '../../models';
import { authorize } from '../../middleware/authorize';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { toDateOnly } from '../../utils/dateOnly';
import { SELF_FIELDS, STAFF_ROLES, staffUpdateSchema, type StaffUpdate } from './schema';

/**
 * Teacher profile (I05). Contract: openapi/openapi.yaml.
 *  - GET   /staff/{id}  StaffProfileDetail   (server A)
 *  - PATCH /staff/{id}  StaffUpdate          (server B)
 * `id` is the staff member's user id (the same id as in the I04 staff list).
 * Access: management sees every card; homeroom / teacher ("scoped") see only their own card.
 */
const router = Router();

const forbidden = () => new AppError(403, 'FORBIDDEN', 'אין הרשאה לפעולה זו');

/** The active school year, as in schedule (T04) and GET /lessons (T02): Institution.activeYearId first, then status. */
async function activeYearId(institutionId: Types.ObjectId) {
  const institution = await Institution.findById(institutionId).select('activeYearId').lean();
  return (
    institution?.activeYearId ??
    (await AcademicYear.findOne({ institutionId, status: 'active' }).select('_id').lean())?._id
  );
}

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
    if (req.accessLevel === 'scoped' && id !== req.user!.id) throw forbidden();

    const institutionId = new Types.ObjectId(req.user!.institutionId);
    const userId = new Types.ObjectId(id);

    const [user, profile] = await Promise.all([
      User.findOne({ _id: userId, institutionId }).lean(),
      StaffProfile.findOne({ userId, institutionId }).lean(),
    ]);
    // a user without a staff profile (a parent, a student) is not a staff member
    if (!user || !profile) throw new AppError(404, 'NOT_FOUND', 'איש הצוות לא נמצא');

    // the classes and subjects of the active school year, as assigned in I06
    const yearId = await activeYearId(institutionId);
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

// PATCH /api/staff/:id  StaffUpdate -> 204
// Shared with I04 (staff list). I04 write is management only, the same as I05 "full", so
// authorize('I05') covers both screens: a secretary (I04 read) gets 403.
router.patch(
  '/staff/:id',
  authorize('I05', 'write'),
  validateBody(staffUpdateSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');
    const body = req.body as StaffUpdate;

    // "scoped": a teacher edits only her own card, and only her name and phone
    if (req.accessLevel === 'scoped') {
      if (id !== req.user!.id) throw forbidden();
      const allowed: readonly string[] = SELF_FIELDS;
      if (Object.keys(body).some((k) => !allowed.includes(k))) throw forbidden();
    }

    const institutionId = new Types.ObjectId(req.user!.institutionId);
    const userId = new Types.ObjectId(id);

    const [user, profile] = await Promise.all([
      User.findOne({ _id: userId, institutionId }).lean(),
      StaffProfile.findOne({ userId, institutionId }).select('_id').lean(),
    ]);
    if (!user || !profile) throw new AppError(404, 'NOT_FOUND', 'איש הצוות לא נמצא');

    const isSelf = id === req.user!.id;
    const wasManager = user.status === 'active' && (user.roles ?? []).includes('management');
    const losesManagement = body.roles !== undefined && !body.roles.includes('management');
    const disables = body.status === 'disabled' && user.status !== 'disabled';

    // the same rules as A04 (useradmins): nobody locks herself out, and an institution always
    // keeps one active manager
    // an invited user has no password yet: making her active here would break the invitation
    // (A02 refuses an existing account) and leave her with no way to sign in
    if (body.status === 'active' && user.status === 'invited')
      throw new AppError(
        409,
        'CONFLICT',
        'איש הצוות עדיין לא קיבל את ההזמנה. אי אפשר להפעיל אותו לפני שיצטרף',
      );
    if (isSelf && disables) throw new AppError(409, 'CONFLICT', 'אי אפשר להשבית את עצמך');
    if (isSelf && losesManagement && wasManager)
      throw new AppError(409, 'CONFLICT', 'אי אפשר להוריד תפקיד לעצמך');
    if (wasManager && (losesManagement || disables)) {
      const managers = await User.countDocuments({
        institutionId,
        status: 'active',
        roles: 'management',
      });
      if (managers <= 1)
        throw new AppError(409, 'CONFLICT', 'חייב להישאר לפחות מנהל פעיל אחד במוסד');
    }

    // contract: a staff member who still has lessons in the timetable cannot be disabled
    if (disables) {
      const yearId = await activeYearId(institutionId);
      const hasLessons =
        yearId && (await Lesson.exists({ institutionId, yearId, teacherId: userId }));
      if (hasLessons)
        throw new AppError(
          409,
          'CONFLICT',
          'לאיש הצוות יש שיעורים במערכת השעות. יש להעביר אותם למורה אחר לפני ההשבתה',
        );
    }

    const { startDate, ...staffFields } = body;
    const userFields: Record<string, unknown> = { ...staffFields };
    // StaffUpdate.roles holds staff roles only: roles outside it (a staff member who is also a
    // parent here) are kept, or she would lose access to her children
    if (staffFields.roles) {
      const staffRoles: readonly string[] = STAFF_ROLES;
      const kept = (user.roles ?? []).filter((r) => !staffRoles.includes(r));
      userFields.roles = [...staffFields.roles, ...kept];
    }
    if (Object.keys(userFields).length > 0) {
      await User.updateOne({ _id: userId }, { $set: userFields });
    }
    if (startDate !== undefined) {
      // stored as midnight UTC: toDateOnly (Israel time) gives back the same day
      await StaffProfile.updateOne(
        { _id: profile._id },
        { $set: { startDate: new Date(startDate) } },
      );
    }
    res.status(204).end();
  }),
);

export default router;
