import { Router } from 'express';
import { Types, type FilterQuery } from 'mongoose';
import { authorize } from '../../middleware/authorize';
import { validateBody } from '../../middleware/validate';
import { SchoolClass, StaffProfile, Subject, TeachingAssignment, User } from '../../models';
import type { SubjectDoc } from '../../models/subject.model';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { parsePagination, toPage } from '../../utils/pagination';
import {
  createSubjectSchema,
  assignTeacherSchema,
  type CreateSubject,
  type AssignTeacher,
} from './schema';

const router = Router();

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000 &&
    'keyPattern' in error &&
    typeof error.keyPattern === 'object' &&
    error.keyPattern !== null &&
    'code' in error.keyPattern
  );
}

function validationError(field: string, message: string): AppError {
  return new AppError(400, 'VALIDATION_ERROR', 'הנתונים שנשלחו אינם תקינים', [{ field, message }]);
}

router.get(
  '/subjects',
  authorize('I06', 'read'),
  asyncHandler(async (req, res) => {
    const { page, size, skip } = parsePagination(req.query);
    const filter: FilterQuery<SubjectDoc> = { institutionId: req.user!.institutionId };

    const [subjects, total] = await Promise.all([
      Subject.find(filter).sort({ name: 1, code: 1 }).skip(skip).limit(size).lean(),
      Subject.countDocuments(filter),
    ]);

    res.json(
      toPage(
        subjects.map((subject) => ({
          id: String(subject._id),
          name: subject.name,
          code: subject.code,
          grades: subject.grades,
        })),
        total,
        page,
        size,
      ),
    );
  }),
);

router.post(
  '/subjects',
  authorize('I06', 'write'),
  validateBody(createSubjectSchema),
  asyncHandler(async (req, res) => {
    const input = req.body as CreateSubject;
    const institutionId = req.user!.institutionId;
    const code = input.code.toUpperCase();
    const duplicateCode = await Subject.exists({ institutionId, code });
    if (duplicateCode) throw validationError('code', 'הקוד כבר קיים במוסד');

    const duplicateName = await Subject.exists({
      institutionId,
      name: input.name,
    }).collation({ locale: 'he', strength: 2 });
    if (duplicateName) throw validationError('name', 'המקצוע כבר קיים במוסד');

    let created;
    try {
      created = await Subject.create({ ...input, code, institutionId });
    } catch (error) {
      if (isDuplicateKeyError(error)) throw validationError('code', 'הקוד כבר קיים במוסד');
      throw error;
    }

    res.status(201).json({ id: String(created._id) });
  }),
);

const TEACHING_ROLES = ['teacher', 'homeroom'];

/** The class of the signed-in user's institution, or 400/404 in the standard error format. */
async function findClass(id: string, institutionId: string) {
  if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');
  const schoolClass = await SchoolClass.findOne({ _id: id, institutionId })
    .select('yearId homeroomTeacherId')
    .lean();
  if (!schoolClass) throw new AppError(404, 'NOT_FOUND', 'הכיתה לא נמצאה');
  return schoolClass;
}

async function listAssignments(classId: Types.ObjectId | string, yearId: Types.ObjectId) {
  const assignments = await TeachingAssignment.find({ classId, yearId })
    .sort({ subjectId: 1, teacherId: 1 })
    .lean();
  return assignments.map((a) => ({
    id: String(a._id),
    classId: String(a.classId),
    subjectId: String(a.subjectId),
    teacherId: String(a.teacherId),
  }));
}

/**
 * Keeps staff_profiles in step with this one class, so the change shows in the teacher profile and
 * in scoped access (getScopedClassIds reads classIds). Only this class is touched: classes of other
 * years stay. The new teacher gets the class and the subject; a former teacher loses the class only
 * when no other assignment is left there and the class is not their homeroom class. Subjects are
 * never removed: the profile may list them for other reasons.
 */
async function syncStaffProfiles(
  institutionId: string,
  schoolClass: { _id: Types.ObjectId; yearId: Types.ObjectId; homeroomTeacherId?: unknown },
  subjectId: Types.ObjectId,
  newTeacherId: string | null,
  formerTeacherIds: string[],
): Promise<void> {
  const classId = schoolClass._id;
  if (newTeacherId) {
    await StaffProfile.updateOne(
      { institutionId, userId: newTeacherId },
      { $addToSet: { classIds: classId, subjectIds: subjectId } },
    );
  }
  for (const teacherId of formerTeacherIds) {
    if (teacherId === newTeacherId) continue;
    if (String(schoolClass.homeroomTeacherId ?? '') === teacherId) continue;
    const stillTeaches = await TeachingAssignment.exists({
      classId,
      yearId: schoolClass.yearId,
      teacherId,
    });
    if (!stillTeaches) {
      await StaffProfile.updateOne(
        { institutionId, userId: teacherId },
        { $pull: { classIds: classId } },
      );
    }
  }
}

router.get(
  '/classes/:id/teaching-assignments',
  authorize('I06', 'read'),
  asyncHandler(async (req, res) => {
    const schoolClass = await findClass(req.params.id, req.user!.institutionId);
    res.json({ items: await listAssignments(req.params.id, schoolClass.yearId) });
  }),
);

/**
 * Sets the teacher of one subject in a class (AssignTeacherRequest): any other teacher of that
 * subject in the class is replaced, and teacherId null removes it. A teacher may teach many classes
 * and a class has a teacher per subject. Grades and assessments are never touched.
 */
router.put(
  '/classes/:id/teaching-assignments',
  authorize('I06', 'write'),
  validateBody(assignTeacherSchema),
  asyncHandler(async (req, res) => {
    const { subjectId, teacherId } = req.body as AssignTeacher;
    const institutionId = req.user!.institutionId;
    const schoolClass = await findClass(req.params.id, institutionId);

    const [subject, teacher] = await Promise.all([
      Subject.exists({ _id: subjectId, institutionId }),
      teacherId
        ? User.findOne({ _id: teacherId, institutionId }).select('status roles').lean()
        : null,
    ]);
    if (!subject) throw new AppError(404, 'NOT_FOUND', 'המקצוע לא נמצא');
    if (teacherId && !teacher) throw new AppError(404, 'NOT_FOUND', 'המורה לא נמצא');
    if (
      teacher &&
      (teacher.status !== 'active' || !teacher.roles.some((r) => TEACHING_ROLES.includes(r)))
    ) {
      throw new AppError(400, 'VALIDATION_ERROR', 'הנתונים שנשלחו אינם תקינים', [
        { field: 'teacherId', message: 'המשתמש אינו מורה פעיל' },
      ]);
    }

    const subjectObjectId = new Types.ObjectId(subjectId);
    const cell = {
      classId: schoolClass._id,
      yearId: schoolClass.yearId,
      subjectId: subjectObjectId,
    };
    const before = await TeachingAssignment.find(cell).select('teacherId').lean();
    await TeachingAssignment.deleteMany(
      teacherId ? { ...cell, teacherId: { $ne: new Types.ObjectId(teacherId) } } : cell,
    );
    if (teacherId) {
      await TeachingAssignment.updateOne(
        { ...cell, teacherId: new Types.ObjectId(teacherId) },
        { $setOnInsert: { institutionId: new Types.ObjectId(institutionId) } },
        { upsert: true },
      );
    }

    await syncStaffProfiles(
      institutionId,
      schoolClass,
      subjectObjectId,
      teacherId,
      before.map((a) => String(a.teacherId)),
    );

    res.status(204).end();
  }),
);

export default router;
