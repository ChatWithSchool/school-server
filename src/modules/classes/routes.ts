import { Router } from 'express';
import { Types } from 'mongoose';
import { authorize } from '../../middleware/authorize';
import { validateBody } from '../../middleware/validate';
import { AcademicYear, Institution, SchoolClass, Student, User } from '../../models';
import { getScopedClassIds } from '../../services/scope';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { toPage } from '../../utils/pagination';
import { classListQuerySchema, createClassSchema, type CreateClass } from './schema';

const router = Router();

async function getActiveYearId(institutionId: string): Promise<Types.ObjectId | undefined> {
  const institution = await Institution.findById(institutionId).select('activeYearId').lean();
  if (institution?.activeYearId) return institution.activeYearId as Types.ObjectId;

  const activeYear = await AcademicYear.findOne({
    institutionId,
    status: 'active',
  })
    .sort({ startDate: -1 })
    .lean();
  return activeYear?._id;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// GET /api/classes?page=1&size=25&q=...&grade=...&sort=name
router.get(
  '/classes',
  authorize('S04', 'read'),
  asyncHandler(async (req, res) => {
    const institutionId = req.user!.institutionId;
    const { page, size, q, grade, sort } = classListQuerySchema.parse(req.query);
    const skip = (page - 1) * size;
    const filter: Record<string, unknown> = { institutionId };

    const yearId = await getActiveYearId(institutionId);
    if (!yearId) throw new AppError(404, 'NOT_FOUND', 'לא נמצאה שנת לימודים פעילה');
    filter.yearId = yearId;

    if (grade) filter.grade = grade;
    if (q) filter.name = { $regex: escapeRegex(q), $options: 'i' };
    if (req.accessLevel === 'scoped') {
      const scopedIds = await getScopedClassIds(req.user!.id);
      filter._id = { $in: scopedIds };
    }

    const sortOrder: Record<string, 1 | -1> =
      sort === 'grade'
        ? { grade: 1, name: 1 }
        : sort === '-grade'
          ? { grade: -1, name: 1 }
          : sort === '-name'
            ? { name: -1 }
            : { name: 1 };

    const [items, total] = await Promise.all([
      SchoolClass.find(filter).sort(sortOrder).skip(skip).limit(size).lean(),
      SchoolClass.countDocuments(filter),
    ]);

    const [counts, teachers] = await Promise.all([
      Student.aggregate<{ _id: Types.ObjectId; count: number }>([
        {
          $match: {
            institutionId: new Types.ObjectId(institutionId),
            classId: { $in: items.map((item) => item._id) },
            deletedAt: { $exists: false },
          },
        },
        { $group: { _id: '$classId', count: { $sum: 1 } } },
      ]),
      User.find({
        _id: { $in: items.flatMap((item) => (item.homeroomTeacherId ? [item.homeroomTeacherId] : [])) },
        institutionId,
      })
        .select('firstName lastName')
        .lean(),
    ]);
    const countByClass = new Map(counts.map((row) => [String(row._id), row.count]));
    const teacherNameById = new Map(
      teachers.map((teacher) => [String(teacher._id), `${teacher.firstName} ${teacher.lastName}`]),
    );

    res.json(
      toPage(
        items.map((item) => ({
          id: String(item._id),
          name: item.name,
          grade: item.grade,
          ...(item.homeroomTeacherId
            ? { homeroomTeacherId: String(item.homeroomTeacherId) }
            : {}),
          homeroomTeacherName: item.homeroomTeacherId
            ? teacherNameById.get(String(item.homeroomTeacherId)) ?? null
            : null,
          studentCount: countByClass.get(String(item._id)) ?? 0,
        })),
        total,
        page,
        size,
      ),
    );
  }),
);

// POST /api/classes
router.post(
  '/classes',
  authorize('S04', 'write'),
  validateBody(createClassSchema),
  asyncHandler(async (req, res) => {
    const institutionId = req.user!.institutionId;
    const body = req.body as CreateClass;
    const yearId = await getActiveYearId(institutionId);
    if (!yearId) throw new AppError(400, 'VALIDATION_ERROR', 'לא מוגדרת שנת לימודים פעילה');

    if (body.homeroomTeacherId && !Types.ObjectId.isValid(body.homeroomTeacherId)) {
      throw new AppError(400, 'BAD_ID', 'מזהה המחנך אינו תקין');
    }

    if (body.homeroomTeacherId) {
      const teacher = await User.findOne({
        _id: body.homeroomTeacherId,
        institutionId,
        status: 'active',
        roles: { $in: ['homeroom', 'teacher'] },
      })
        .select('_id')
        .lean();
      if (!teacher) throw new AppError(404, 'NOT_FOUND', 'המחנך לא נמצא');

      const existing = await SchoolClass.findOne({
        institutionId,
        yearId,
        homeroomTeacherId: body.homeroomTeacherId,
      }).lean();
      if (existing) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          `מחנך זה כבר משויך לכיתה ${existing.name}`,
        );
      }
    }

    const created = await SchoolClass.create({
      institutionId,
      yearId,
      name: body.name,
      grade: body.grade,
      homeroomTeacherId: body.homeroomTeacherId
        ? new Types.ObjectId(body.homeroomTeacherId)
        : undefined,
    });
    res.status(201).json({ id: String(created._id) });
  }),
);

export default router;
