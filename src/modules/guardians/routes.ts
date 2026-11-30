import { Router } from 'express';
import { Types } from 'mongoose';
import { authorize } from '../../middleware/authorize';
import { asyncHandler } from '../../utils/asyncHandler';
import { AppError } from '../../utils/AppError';
import { Student } from '../../models';
import { getScopedClassIds } from '../../services/scope';

const router = Router();

const OBJECT_ID_RE = /^[a-f\d]{24}$/i;

// GET /api/students/{id} (A08)
router.get(
    '/students/:id',
    (req, res, next) => {
        if (!OBJECT_ID_RE.test(String(req.params.id))) {
            next('route');
            return;
        }
        next();
    },
    authorize('A08', 'read'),
    asyncHandler(async (req, res) => {
        const student = await Student.findOne({
            _id: new Types.ObjectId(String(req.params.id)),
            institutionId: req.user!.institutionId,
            deletedAt: null,
        }).lean();

        if (!student) {
            throw new AppError(404, 'NOT_FOUND', 'Student not found');
        }

        if (req.accessLevel === 'scoped') {
            const allowed = (await getScopedClassIds(req.user!.id)).map(String);

            if (!student.classId || !allowed.includes(String(student.classId))) {
                throw new AppError(403, 'FORBIDDEN', 'No access to this student');
            }
        }

        const guardians = (student.guardians ?? []).map((g) => ({
            name: g.name,
            relation: g.relation,
            phone: g.phone,
            email: g.email,
            userId: g.userId ? String(g.userId) : undefined,
        }));

        res.json({
            id: String(student._id),
            firstName: student.firstName,
            lastName: student.lastName,
            nationalId: student.nationalId,
            classId: student.classId ? String(student.classId) : null,
            status: student.status,
            guardians,
        });
    }),
);

// DELETE /api/students/{id}/guardians/{gid} (A08)
// ההנחה: gid הוא userId של ההורה (ממתין לאישור ראש הצוות)
router.delete(
    '/students/:id/guardians/:gid',
    authorize('A08', 'write'),
    asyncHandler(async (req, res) => {
        const id = String(req.params.id);
        const gid = String(req.params.gid);

        // 400: מזהה לא תקין (החוזה מגדיר 400 ל-DELETE)
        if (!OBJECT_ID_RE.test(id) || !OBJECT_ID_RE.test(gid)) {
            throw new AppError(400, 'BAD_ID', 'Invalid id');
        }

        // 404: תלמיד לא קיים, או ממוסד אחר (הסינון לפי institutionId)
        const student = await Student.findOne({
            _id: new Types.ObjectId(id),
            institutionId: req.user!.institutionId,
            deletedAt: null,
        }).lean();

        if (!student) {
            throw new AppError(404, 'NOT_FOUND', 'Student not found');
        }

        // 403: משתמש עם גישה מוגבלת (scoped) לכיתות שלו בלבד, כמו ב-GET
        if (req.accessLevel === 'scoped') {
            const allowed = (await getScopedClassIds(req.user!.id)).map(String);
            if (!student.classId || !allowed.includes(String(student.classId))) {
                throw new AppError(403, 'FORBIDDEN', 'No access to this student');
            }
        }

        // מוחקים את ההורה מהמערך. matchedCount 0 = ההורה לא מקושר לתלמיד
        const guardianUserId = new Types.ObjectId(gid);
        const result = await Student.updateOne(
            { _id: student._id, 'guardians.userId': guardianUserId },
            { $pull: { guardians: { userId: guardianUserId } } },
        );

        if (result.matchedCount === 0) {
            throw new AppError(404, 'NOT_FOUND', 'Guardian not found');
        }

        res.status(204).send(); // לפי החוזה: 204 בלי body
    }),
);

export default router;
