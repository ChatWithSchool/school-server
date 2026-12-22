import { Types } from 'mongoose';
import { Lesson, Room, SchoolClass, Subject, User } from '../../models';
import { AppError } from '../../utils/AppError';
import type { LessonInput } from './schema';

/** LessonValidation.conflicts[] in the contract */
export type LessonConflict = {
  type: 'teacher' | 'class' | 'room' | 'room_inactive';
  lessonId: string | null;
  message: string;
};

const DAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי'];
const oid = (id: string) => new Types.ObjectId(id);

/**
 * Checks that every id in the body belongs to the user's institution (404 otherwise) and returns
 * the school year of the lesson: the year of its class.
 * groupId is not checked here: Group belongs to the groups module, and a module does not import
 * another module's model (lint rule). Open question for the team lead.
 */
export async function checkReferences(institutionId: Types.ObjectId, body: LessonInput) {
  const [cls, subject, teacher, room] = await Promise.all([
    SchoolClass.findOne({ _id: oid(body.classId), institutionId })
      .select('yearId')
      .lean(),
    Subject.exists({ _id: oid(body.subjectId), institutionId }),
    User.exists({
      _id: oid(body.teacherId),
      institutionId,
      roles: { $in: ['teacher', 'homeroom'] },
      status: 'active',
    }),
    body.roomId ? Room.exists({ _id: oid(body.roomId), institutionId }) : true,
  ]);
  if (!cls) throw new AppError(404, 'NOT_FOUND', 'הכיתה לא נמצאה');
  if (!subject) throw new AppError(404, 'NOT_FOUND', 'המקצוע לא נמצא');
  if (!teacher) throw new AppError(404, 'NOT_FOUND', 'המורה לא נמצא');
  if (!room) throw new AppError(404, 'NOT_FOUND', 'החדר לא נמצא');
  return { yearId: cls.yearId as Types.ObjectId };
}

/**
 * Every conflict of the lesson with the other lessons in the same slot of the same year (screen
 * rules: a teacher, a class and a room cannot be in two places at once; no lessons in an inactive
 * room). `selfId` is the lesson being edited, so it does not clash with itself.
 * A cross-class group is stored as one lesson per class with the same groupId in the same slot:
 * those lessons do not clash with each other, and each one blocks its own class.
 */
export async function findConflicts(
  institutionId: Types.ObjectId,
  yearId: Types.ObjectId,
  body: LessonInput,
  selfId?: string,
): Promise<LessonConflict[]> {
  const when = `ביום ${DAY_NAMES[body.dayOfWeek]} בשיעור ${body.period}`;
  const conflicts: LessonConflict[] = [];

  if (body.roomId) {
    const room = await Room.findOne({ _id: oid(body.roomId), institutionId })
      .select('name active')
      .lean();
    if (room && room.active === false) {
      conflicts.push({
        type: 'room_inactive',
        lessonId: null,
        message: `${room.name} מושבת כרגע, ואי אפשר לשבץ בו שיעורים.`,
      });
    }
  }

  const sameSlot = await Lesson.find({
    institutionId,
    yearId,
    dayOfWeek: body.dayOfWeek,
    period: body.period,
    ...(selfId ? { _id: { $ne: oid(selfId) } } : {}),
  }).lean();
  const others = sameSlot;
  if (!others.length) return conflicts;
  // lessons of the same cross-class group share the teacher and the room on purpose; the class
  // is still checked, so two lessons of one group in the same class are caught
  const sameGroup = (l: { groupId?: unknown }) =>
    Boolean(body.groupId && l.groupId && String(l.groupId) === body.groupId);

  // names for the messages
  const ids = (values: unknown[]) => [...new Set(values.filter(Boolean).map(String))];
  const [classes, subjects, teachers, rooms] = await Promise.all([
    SchoolClass.find({ _id: { $in: ids(others.map((l) => l.classId)) } })
      .select('name')
      .lean(),
    Subject.find({ _id: { $in: ids(others.map((l) => l.subjectId)) } })
      .select('name')
      .lean(),
    User.find({ _id: { $in: ids(others.map((l) => l.teacherId)) } })
      .select('firstName lastName')
      .lean(),
    Room.find({ _id: { $in: ids(others.map((l) => l.roomId)) } })
      .select('name')
      .lean(),
  ]);
  const name = (list: { _id: unknown; name?: string }[], id: unknown) =>
    list.find((x) => String(x._id) === String(id))?.name ?? '';
  const teacherName = (id: unknown) => {
    const t = teachers.find((x) => String(x._id) === String(id));
    return t ? `${t.firstName} ${t.lastName}` : '';
  };

  for (const other of others) {
    const lessonId = String(other._id);
    const subject = name(subjects, other.subjectId);
    const className = name(classes, other.classId);
    const grouped = sameGroup(other);
    if (!grouped && String(other.teacherId) === body.teacherId) {
      conflicts.push({
        type: 'teacher',
        lessonId,
        message: `${teacherName(other.teacherId)} כבר מלמד/ת ${subject} בכיתה ${className} ${when}.`,
      });
    }
    if (String(other.classId) === body.classId) {
      conflicts.push({
        type: 'class',
        lessonId,
        message: `לכיתה ${className} כבר יש שיעור ${subject} ${when}.`,
      });
    }
    if (!grouped && body.roomId && other.roomId && String(other.roomId) === body.roomId) {
      conflicts.push({
        type: 'room',
        lessonId,
        message: `${name(rooms, other.roomId)} תפוס ${when}: ${subject} של כיתה ${className}.`,
      });
    }
  }
  return conflicts;
}

/**
 * A save with a conflict (an inactive room too) is refused with 409. No details: Error.details in
 * the contract is a list of { field, message }; the full list of conflicts comes from /validate.
 */
export function refuseConflicts(conflicts: LessonConflict[]): void {
  if (conflicts.length) throw new AppError(409, 'CONFLICT', conflicts[0].message);
}
