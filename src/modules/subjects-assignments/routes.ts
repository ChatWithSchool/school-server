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
    .select('yearId grade')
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
 * Keeps staff_profiles in step with the assignments, so the change shows in the teacher profile
 * and scoped access: classIds = classes taught this year + the homeroom class; new subjects are
 * added (subjects are never removed: the profile may list them for other reasons).
 */
async function syncStaffProfiles(
  institutionId: string,
  yearId: Types.ObjectId,
  teacherIds: string[],
): Promise<void> {
  for (const teacherId of teacherIds) {
    const [assignments, homeroom] = await Promise.all([
      TeachingAssignment.find({ institutionId, yearId, teacherId })
        .select('classId subjectId')
        .lean(),
      SchoolClass.find({ institutionId, yearId, homeroomTeacherId: teacherId })
        .select('_id')
        .lean(),
    ]);
    const classIds = [
      ...new Set([
        ...assignments.map((a) => String(a.classId)),
        ...homeroom.map((c) => String(c._id)),
      ]),
    ].map((id) => new Types.ObjectId(id));
    const subjectIds = [...new Set(assignments.map((a) => String(a.subjectId)))].map(
      (id) => new Types.ObjectId(id),
    );
    await StaffProfile.updateOne(
      { institutionId, userId: teacherId },
      { $set: { classIds }, $addToSet: { subjectIds: { $each: subjectIds } } },
    );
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
  asyncHandler(async (req, res, next) => {
    // the class is checked before the body, so an unknown class is 404 and not 400
    res.locals.yearId = (await findClass(req.params.id, req.user!.institutionId)).yearId;
    next();
  }),
  validateBody(assignTeacherSchema),
  asyncHandler(async (req, res) => {
    const { subjectId, teacherId } = req.body as AssignTeacher;
    const institutionId = req.user!.institutionId;
    const classId = new Types.ObjectId(req.params.id);
    const yearId = res.locals.yearId as Types.ObjectId;

    const [subject, teacher] = await Promise.all([
      Subject.exists({ _id: subjectId, institutionId }),
      teacherId
        ? User.exists({
            _id: teacherId,
            institutionId,
            status: 'active',
            roles: { $in: TEACHING_ROLES },
          })
        : null,
    ]);
    const details: { field: string; message: string }[] = [];
    if (!subject) details.push({ field: 'subjectId', message: 'המקצוע לא נמצא במוסד' });
    if (teacherId && !teacher) {
      details.push({ field: 'teacherId', message: 'המורה לא נמצא במוסד או שאינו מורה פעיל' });
    }
    if (details.length) {
      throw new AppError(400, 'VALIDATION_ERROR', 'הנתונים שנשלחו אינם תקינים', details);
    }

    const cell = { classId, yearId, subjectId: new Types.ObjectId(subjectId) };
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

    const affected = new Set(before.map((a) => String(a.teacherId)));
    if (teacherId) affected.add(teacherId);
    await syncStaffProfiles(institutionId, yearId, [...affected]);

    res.status(204).end();
  }),
);

export default router;
