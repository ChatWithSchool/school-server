import { Router } from 'express';
import { Types } from 'mongoose';
import { User } from '../../models';
import { authorize } from '../../middleware/authorize';
import { validateBody } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { loadStudentForUser, parseStudentId } from './access';
import { StudentNote } from './model';
import { createNoteSchema, type CreateNote } from './schema';

/**
 * Student card (S03) and behavior notes (S06). Contract: openapi/openapi.yaml.
 *  - GET  /students/{id}          S03  Student
 *  - GET  /students/{id}/tags     S03  StudentTagList
 *  - GET  /students/{id}/notes    S06  StudentNoteList
 *  - POST /students/{id}/notes    S06  (belongs to server B, PEDA-58; written here already)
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
    res.json({
      id: String(s._id),
      firstName: s.firstName,
      lastName: s.lastName,
      nationalId: s.nationalId,
      birthDate: dateOnly(s.birthDate),
      classId: s.classId ? String(s.classId) : undefined,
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

export default router;
