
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

export default router;
