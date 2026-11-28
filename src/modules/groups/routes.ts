import { Router } from 'express';
import { Types } from 'mongoose';
import { authorize } from '../../middleware/authorize';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { toPage } from '../../utils/pagination';
import { AcademicYear, Institution, SchoolClass, Student, Subject, User } from '../../models';
import { getScopedClassIds } from '../../services/scope';
import { Group, GroupMember } from './model';
import {
  createGroupSchema,
  groupListQuerySchema,
  updateGroupSchema,
  type CreateGroup,
} from './schema';

const router = Router();

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function getActiveYearId(institutionId: string): Promise<Types.ObjectId | undefined> {
  const institution = await Institution.findById(institutionId).select('activeYearId').lean();
  if (institution?.activeYearId) return institution.activeYearId as Types.ObjectId;

  const year = await AcademicYear.findOne({ institutionId, status: 'active' })
    .sort({ startDate: -1 })
    .lean();
  return year?._id;
}

// GET /api/groups?page=1&size=25&q=...&type=study&sort=name
router.get(
  '/groups',
  authorize('S04', 'read'),
  asyncHandler(async (req, res) => {
    const institutionId = req.user!.institutionId;
    const { page, size, q, type, gradeLevel, sort } = groupListQuerySchema.parse(req.query);
    const skip = (page - 1) * size;
    const filter: Record<string, unknown> = { institutionId };

    const yearId = await getActiveYearId(institutionId);
    if (!yearId) throw new AppError(404, 'NOT_FOUND', 'לא נמצאה שנת לימודים פעילה');
    filter.yearId = yearId;
    if (type) filter.type = type;
    if (q) filter.name = { $regex: escapeRegex(q), $options: 'i' };
    if (gradeLevel) filter.gradeLevel = gradeLevel;

    if (req.accessLevel === 'scoped') {
      const scopedIds = await getScopedClassIds(req.user!.id);
      const scopedStudents = await Student.find({
        institutionId,
        classId: { $in: scopedIds },
      })
        .select('_id')
        .lean();
      const memberships = await GroupMember.find({
        institutionId,
        studentId: { $in: scopedStudents.map((student) => student._id) },
      })
        .select('groupId')
        .lean();
      const allowedGroupIds = [
        ...new Set(memberships.map((membership) => String(membership.groupId))),
      ];
      filter.$or = [
        { classIds: { $in: scopedIds } },
        { _id: { $in: allowedGroupIds.map((id) => new Types.ObjectId(id)) } },
      ];
    }

    const sortOrder: Record<string, 1 | -1> =
      sort === '-name' ? { name: -1 } : sort === 'type' ? { type: 1, name: 1 } : { name: 1 };

    const [items, total] = await Promise.all([
      Group.find(filter).sort(sortOrder).skip(skip).limit(size).lean(),
      Group.countDocuments(filter),
    ]);

    const groupIds = items.map((item) => item._id);
    const memberDocs = await GroupMember.find({
      institutionId,
      groupId: { $in: groupIds },
    })
      .select('groupId studentId')
      .lean();
    const studentIdsByGroup = new Map<string, Set<string>>();
    for (const member of memberDocs) {
      const groupId = String(member.groupId);
      const studentIds = studentIdsByGroup.get(groupId) ?? new Set<string>();
      studentIds.add(String(member.studentId));
      studentIdsByGroup.set(groupId, studentIds);
    }

    res.json(
      toPage(
        items.map((item) => {
          const memberIds = [...(studentIdsByGroup.get(String(item._id)) ?? [])];
          return {
            id: String(item._id),
            name: item.name,
            type: item.type ?? 'study',
            gradeLevel: item.gradeLevel ?? null,
            subjectId: item.subjectId ? String(item.subjectId) : null,
            teacherId: item.teacherId ? String(item.teacherId) : null,
            classIds: (item.classIds ?? []).map(String),
            studentIds: memberIds,
            memberCount: memberIds.length,
          };
        }),
        total,
        page,
        size,
      ),
    );
  }),
);

// POST /api/groups
router.post(
  '/groups',
  authorize('S04', 'write'),
  validateBody(createGroupSchema),
  asyncHandler(async (req, res) => {
    const institutionId = req.user!.institutionId;
    const body = req.body as CreateGroup;
    const yearId = await getActiveYearId(institutionId);
    if (!yearId) throw new AppError(400, 'VALIDATION_ERROR', 'לא מוגדרת שנת לימודים פעילה');

    for (const [field, value] of [
      ['subjectId', body.subjectId],
      ['teacherId', body.teacherId],
    ] as const) {
      if (value && !Types.ObjectId.isValid(value)) {
        throw new AppError(400, 'BAD_ID', `מזהה ${field} אינו תקין`);
      }
    }
    for (const classId of body.classIds ?? []) {
      if (!Types.ObjectId.isValid(classId)) {
        throw new AppError(400, 'BAD_ID', 'מזהה כיתה אינו תקין');
      }
    }

    if (body.subjectId) {
      const subject = await Subject.findOne({
        _id: body.subjectId,
        institutionId,
      })
        .select('_id')
        .lean();
      if (!subject) throw new AppError(404, 'NOT_FOUND', 'המקצוע לא נמצא');
    }
    if (body.teacherId) {
      const teacher = await User.findOne({
        _id: body.teacherId,
        institutionId,
        status: 'active',
        roles: { $in: ['teacher', 'homeroom'] },
      })
        .select('_id')
        .lean();
      if (!teacher) throw new AppError(404, 'NOT_FOUND', 'המורה לא נמצא');
    }

    const classes = body.classIds?.length
      ? await SchoolClass.find({
          _id: { $in: body.classIds },
          institutionId,
          yearId,
        })
          .select('_id')
          .lean()
      : [];
    if (body.classIds?.length && classes.length !== new Set(body.classIds).size) {
      throw new AppError(404, 'NOT_FOUND', 'אחת מהכיתות לא נמצאה');
    }

    const created = await Group.create({
      institutionId,
      yearId,
      name: body.name,
      type: body.type,
      gradeLevel: body.gradeLevel ?? null,
      subjectId: body.subjectId ? new Types.ObjectId(body.subjectId) : null,
      teacherId: body.teacherId ? new Types.ObjectId(body.teacherId) : null,
      classIds: (body.classIds ?? []).map((id) => new Types.ObjectId(id)),
    });
    res.status(201).json({ id: String(created._id) });
  }),
);

// PUT /api/groups/:id
router.put(
  '/groups/:id',
  authorize('S04', 'write'),
  validateBody(updateGroupSchema),
  asyncHandler(async (req, res) => {
    if (!Types.ObjectId.isValid(req.params.id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');
    const updated = await Group.findOneAndUpdate(
      { _id: req.params.id, institutionId: req.user!.institutionId },
      { $set: req.body },
      { new: true },
    );
    if (!updated) throw new AppError(404, 'NOT_FOUND', 'הרשומה לא נמצאה');
    res.status(204).end();
  }),
);

// DELETE /api/groups/:id
router.delete(
  '/groups/:id',
  authorize('S04', 'write'),
  asyncHandler(async (req, res) => {
    if (!Types.ObjectId.isValid(req.params.id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');
    const removed = await Group.findOneAndDelete({
      _id: req.params.id,
      institutionId: req.user!.institutionId,
    });
    if (!removed) throw new AppError(404, 'NOT_FOUND', 'הרשומה לא נמצאה');
    res.status(204).end();
  }),
);

export default router;
