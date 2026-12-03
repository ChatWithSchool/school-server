import type { Request } from 'express';
import { Types } from 'mongoose';
import { Student } from '../../models';
import { getScopedClassIds } from '../../services/scope';
import { AppError } from '../../utils/AppError';

export const parseStudentId = (raw: string): Types.ObjectId => {
  if (!Types.ObjectId.isValid(raw)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');
  return new Types.ObjectId(raw);
};

/**
 * Loads the student and checks that the signed-in user may work with it. Always filters by the
 * institution of the token, and never returns a soft-deleted student.
 *  - `full` (management, secretary): any student of the institution.
 *  - `scoped`: a homeroom teacher or teacher reaches only students of their own classes; a parent
 *    reaches only their own children (a guardian linked to the user).
 * 403 does not reveal whether the student exists: for a `scoped` user a missing student and a
 * student they may not see give the same answer (the UX principle for 403 messages).
 * A `full` user gets 404 for a student that does not exist.
 */
export async function loadStudentForUser(req: Request, studentId: Types.ObjectId) {
  const student = await Student.findOne({
    _id: studentId,
    institutionId: req.user!.institutionId,
    deletedAt: null,
  }).lean();

  if (req.accessLevel === 'scoped') {
    const { id, roles } = req.user!;
    let allowed = false;
    if (student && roles.some((r) => r === 'homeroom' || r === 'teacher')) {
      const classIds = await getScopedClassIds(id);
      const classId = student.classId;
      allowed = !!classId && classIds.some((c) => c.equals(classId));
    }
    if (student && !allowed && roles.includes('parent')) {
      allowed = (student.guardians ?? []).some((g) => !!g.userId && String(g.userId) === id);
    }
    if (!allowed) throw new AppError(403, 'FORBIDDEN', 'אין הרשאה לפעולה זו');
  }
  if (!student) throw new AppError(404, 'NOT_FOUND', 'התלמיד לא נמצא');
  return student;
}
