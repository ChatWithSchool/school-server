import { Router } from 'express';
import { Types } from 'mongoose';
import { authorize } from '../../middleware/authorize';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { toPage } from '../../utils/pagination';
import { Student, Subject, User } from '../../models';
import { getScopedClassIds } from '../../services/scope';
import { Group, GroupMember } from './model';
import { escapeRegex, getActiveYearId } from '../../utils/s04';
import {
  createGroupSchema,
  groupListQuerySchema,
  setGroupMembersSchema,
  type CreateGroup,
  type SetGroupMembers,
} from './schema';

const router = Router();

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
    filter.type = type;
    if (q) filter.name = { $regex: escapeRegex(q), $options: 'i' };
    if (gradeLevel) filter.gradeLevel = gradeLevel;

    if (
      req.accessLevel === 'scoped' ||
      (req.accessLevel === 'read' && req.user!.roles.includes('homeroom'))
    ) {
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
      filter._id = { $in: allowedGroupIds.map((id) => new Types.ObjectId(id)) };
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

    const created = await Group.create({
      institutionId,
      yearId,
      name: body.name,
      type: body.type,
      gradeLevel: body.gradeLevel ?? null,
      subjectId: body.subjectId ? new Types.ObjectId(body.subjectId) : null,
      teacherId: body.teacherId ? new Types.ObjectId(body.teacherId) : null,
    });
    res.status(201).json({ id: String(created._id) });
  }),
);

// PUT /api/groups/:id/members — מחליף את רשימת החברים ברשימה שנשלחה
router.put(
  '/groups/:id/members',
  authorize('S04', 'write'),
  validateBody(setGroupMembersSchema),
  asyncHandler(async (req, res) => {
    const institutionId = req.user!.institutionId;
    const { studentIds } = req.body as SetGroupMembers;
    if (!Types.ObjectId.isValid(req.params.id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');

    const group = await Group.findOne({ _id: req.params.id, institutionId }).select('_id').lean();
    if (!group) throw new AppError(404, 'NOT_FOUND', 'הקבוצה לא נמצאה');

    // כל התלמידים חייבים להיות של המוסד, ולא מחוקים
    const found = await Student.countDocuments({
      _id: { $in: studentIds },
      institutionId,
      deletedAt: null,
    });
    if (found !== studentIds.length) throw new AppError(404, 'NOT_FOUND', 'תלמיד לא נמצא');

    // מסירים את מי שלא ברשימה, ומוסיפים את מי שחסר (בלי לגעת בקיימים)
    await GroupMember.deleteMany({
      institutionId,
      groupId: group._id,
      studentId: { $nin: studentIds },
    });
    if (studentIds.length > 0) {
      await GroupMember.bulkWrite(
        studentIds.map((studentId) => ({
          updateOne: {
            filter: { groupId: group._id, studentId: new Types.ObjectId(studentId) },
            update: {
              $setOnInsert: {
                institutionId: new Types.ObjectId(institutionId),
                groupId: group._id,
                studentId: new Types.ObjectId(studentId),
              },
            },
            upsert: true,
          },
        })),
      );
    }
    res.status(204).end();
  }),
);

export default router;
