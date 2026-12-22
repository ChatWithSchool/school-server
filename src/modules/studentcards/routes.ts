import { Router, type Request, type RequestHandler } from 'express';
import { Types } from 'mongoose';
import { SchoolClass, Student, User } from '../../models';
import { authorize } from '../../middleware/authorize';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { loadStudentForUser, parseStudentId } from './access';
import { StudentNote } from './model';
import { createNoteSchema, tagSchema, type CreateNote, type TagInput } from './schema';
import { studentSummaryNumbers } from './summary';

/**
 * Student card (S03) and behavior notes (S06). Contract: openapi/openapi.yaml.
 *  - GET  /students/{id}          S03  Student
 *  - GET  /students/{id}/summary  S03  StudentSummary (the numbers: summary.ts)
 *  - GET  /students/{id}/tags     S03  StudentTagList
 *  - GET  /students/{id}/notes    S06  StudentNoteList
 *  - POST /students/{id}/notes    S06  (belongs to server B, PEDA-58; written here already)
 *  - POST   /students/{id}/tags        S03  StudentTagList (server B)
 *  - DELETE /students/{id}/tags/{tag}  S03  StudentTagList (server B)
 * Authorization: JWT (requireAuth, mounted by the loader) + permission matrix (authorize) and the
 * checks of loadStudentForUser (the institution, the class of a teacher, the child of a parent).
 */
const router = Router();

const dateOnly = (d?: Date | null): string | undefined =>
  d ? d.toISOString().slice(0, 10) : undefined;

// GET /api/students/:id  (S03). Only a 24-character id: paths such as /students/check-duplicate
// and /students/bulk belong to other modules and must not be answered here.
router.get(
  '/students/:id([0-9a-fA-F]{24})',
  authorize('S03', 'read'),
  asyncHandler(async (req, res) => {
    const s = await loadStudentForUser(req, parseStudentId(req.params.id));
    // className: the name of the student's class in the user's institution, or null
    const cls = s.classId
      ? await SchoolClass.findOne({ _id: s.classId, institutionId: req.user!.institutionId })
          .select('name')
          .lean()
      : null;
    res.json({
      id: String(s._id),
      firstName: s.firstName,
      lastName: s.lastName,
      nationalId: s.nationalId,
      birthDate: dateOnly(s.birthDate),
      classId: s.classId ? String(s.classId) : undefined,
      className: cls?.name ?? null,
      guardians: (s.guardians ?? []).map((g) => ({
        name: g.name,
        relation: g.relation,
        phone: g.phone,
        email: g.email,
        userId: g.userId ? String(g.userId) : undefined,
      })),
      address: s.address,
      notes: s.notes,
      tags: s.tags ?? [],
      status: s.status ?? 'active',
    });
  }),
);

// GET /api/students/:id/summary  (S03). The cards at the top of the student card.
router.get(
  '/students/:id/summary',
  authorize('S03', 'read'),
  asyncHandler(async (req, res) => {
    const studentId = parseStudentId(req.params.id);
    const student = await loadStudentForUser(req, studentId);
    const numbers = await studentSummaryNumbers(
      new Types.ObjectId(req.user!.institutionId),
      studentId,
    );
    res.json({ studentId: String(studentId), ...numbers, tags: student.tags ?? [] });
  }),
);

// GET /api/students/:id/tags  (S03)
router.get(
  '/students/:id/tags',
  authorize('S03', 'read'),
  asyncHandler(async (req, res) => {
    const s = await loadStudentForUser(req, parseStudentId(req.params.id));
    res.json({ items: s.tags ?? [] });
  }),
);

// GET /api/students/:id/notes  (S06). The newest note first; soft-deleted notes are hidden.
router.get(
  '/students/:id/notes',
  authorize('S06', 'read'),
  asyncHandler(async (req, res) => {
    const studentId = parseStudentId(req.params.id);
    await loadStudentForUser(req, studentId);

    const rows = await StudentNote.find({
      institutionId: new Types.ObjectId(req.user!.institutionId),
      studentId,
      deletedAt: null,
    })
      .sort({ createdAt: -1, _id: -1 })
      .lean();

    const authors = await User.find({ _id: { $in: rows.map((n) => n.authorId) } })
      .select('firstName lastName')
      .lean();
    const authorName = new Map(authors.map((u) => [String(u._id), `${u.firstName} ${u.lastName}`]));

    res.json({
      items: rows.map((n) => ({
        id: String(n._id),
        studentId: String(n.studentId),
        authorId: String(n.authorId),
        authorName: authorName.get(String(n.authorId)),
        type: n.type,
        severity: n.severity ?? null,
        text: n.text,
        visibleToParent: n.visibleToParent ?? false,
        createdAt: n.createdAt,
      })),
    });
  }),
);

// POST /api/students/:id/notes  (S06)
router.post(
  '/students/:id/notes',
  authorize('S06', 'write'),
  validateBody(createNoteSchema),
  asyncHandler(async (req, res) => {
    const studentId = parseStudentId(req.params.id);
    await loadStudentForUser(req, studentId);

    const body = req.body as CreateNote;
    const created = await StudentNote.create({
      institutionId: req.user!.institutionId,
      studentId,
      authorId: req.user!.id,
      type: body.type,
      severity: body.severity,
      text: body.text,
      visibleToParent: body.visibleToParent,
    });
    res.status(201).json({ id: String(created._id) });
  }),
);

// Saves the tags of a student and returns them as StudentTagList: { items }.
async function saveTags(
  req: Request,
  studentId: Types.ObjectId,
  change: { $addToSet: { tags: string } } | { $pull: { tags: string } },
) {
  const updated = await Student.findOneAndUpdate(
    { _id: studentId, institutionId: req.user!.institutionId, deletedAt: null },
    change,
    { new: true },
  ).lean();
  if (!updated) throw new AppError(404, 'NOT_FOUND', 'התלמיד לא נמצא');
  return { items: updated.tags ?? [] };
}

// Tags are a tool of the staff: a parent (scoped on S03) may see them but not change them.
const STAFF_ROLES = ['management', 'secretary', 'homeroom', 'teacher'];
const staffOnly: RequestHandler = (req, _res, next) =>
  req.user?.roles.some((r) => STAFF_ROLES.includes(r))
    ? next()
    : next(new AppError(403, 'FORBIDDEN', 'אין הרשאה לפעולה זו'));
// POST /api/students/:id/tags  (S03). A tag the student already has is not added again.
router.post(
  '/students/:id/tags',
  authorize('S03', 'write'),
  staffOnly,
  validateBody(tagSchema),
  asyncHandler(async (req, res) => {
    const studentId = parseStudentId(req.params.id);
    await loadStudentForUser(req, studentId);
    const { tag } = req.body as TagInput;
    res.json(await saveTags(req, studentId, { $addToSet: { tags: tag } }));
  }),
);

// DELETE /api/students/:id/tags/:tag  (S03). The tag arrives URL-encoded; Express decodes it.
// Removing a tag the student does not have changes nothing and still answers 200.
router.delete(
  '/students/:id/tags/:tag',
  authorize('S03', 'write'),
  staffOnly,
  asyncHandler(async (req, res) => {
    const studentId = parseStudentId(req.params.id);
    const { tag } = tagSchema.parse({ tag: req.params.tag });
    await loadStudentForUser(req, studentId);
    res.json(await saveTags(req, studentId, { $pull: { tags: tag } }));
  }),
);

export default router;
