import { Router } from 'express';
import { Types } from 'mongoose';
import { authorize } from '../../middleware/authorize';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { parsePagination, toPage } from '../../utils/pagination';
import { User } from '../../models';
import { updateUserSchema, type UpdateUser } from './schema';

const router = Router();

const isActiveManager = (u: { status?: string | null; roles?: string[] | null }) =>
  u.status === 'active' && (u.roles ?? []).includes('management');

// GET /api/users?role=&status=&q=&page=1&size=25
router.get(
  '/users',
  authorize('A04', 'read'),
  asyncHandler(async (req, res) => {
    const { page, size, skip } = parsePagination(req.query);
    const filter: Record<string, unknown> = { institutionId: req.user!.institutionId };

    const { role, status, q } = req.query;
    if (typeof role === 'string' && role) filter.roles = role;
    if (typeof status === 'string' && status) filter.status = status;
    if (typeof q === 'string' && q.trim()) {
      const safe = q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(safe, 'i');
      filter.$or = [{ firstName: rx }, { lastName: rx }, { email: rx }];
    }

    const [items, total] = await Promise.all([
      // a stable sort: same last name -> first name -> id, so paging never skips or repeats a user
      User.find(filter).sort({ lastName: 1, firstName: 1, _id: 1 }).skip(skip).limit(size).lean(),
      User.countDocuments(filter),
    ]);

    const mapped = items.map((u) => ({
      id: String(u._id),
      firstName: u.firstName,
      lastName: u.lastName,
      email: u.email,
      roles: u.roles ?? [],
      status: u.status,
      lastLoginAt: u.lastLoginAt ?? null,
    }));

    res.json(toPage(mapped, total, page, size));
  }),
);

// PATCH /api/users/:id  { roles }
router.patch(
  '/users/:id',
  authorize('A04', 'write'),
  validateBody(updateUserSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');
    const institutionId = req.user!.institutionId;

    const target = await User.findOne({ _id: id, institutionId }).lean();
    if (!target) throw new AppError(404, 'NOT_FOUND', 'המשתמש לא נמצא');

    const { roles } = req.body as UpdateUser;
    const losesManagement =
      (target.roles ?? []).includes('management') && !roles.includes('management');

    if (losesManagement && String(target._id) === req.user!.id)
      throw new AppError(409, 'CONFLICT', 'אי אפשר להוריד תפקיד לעצמך');

    if (losesManagement && isActiveManager(target)) {
      const managers = await User.countDocuments({
        institutionId,
        status: 'active',
        roles: 'management',
      });
      if (managers <= 1)
        throw new AppError(409, 'CONFLICT', 'חייב להישאר לפחות מנהל פעיל אחד במוסד');
    }

    await User.updateOne({ _id: target._id }, { $set: { roles } });
    res.status(204).end();
  }),
);

// POST /api/users/:id/deactivate
router.post(
  '/users/:id/deactivate',
  authorize('A04', 'write'),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');
    const institutionId = req.user!.institutionId;

    const target = await User.findOne({ _id: id, institutionId }).lean();
    if (!target) throw new AppError(404, 'NOT_FOUND', 'המשתמש לא נמצא');

    if (String(target._id) === req.user!.id)
      throw new AppError(409, 'CONFLICT', 'אי אפשר להשבית את עצמך');

    if (isActiveManager(target)) {
      const managers = await User.countDocuments({
        institutionId,
        status: 'active',
        roles: 'management',
      });
      if (managers <= 1)
        throw new AppError(409, 'CONFLICT', 'אי אפשר להשבית את המנהל הפעיל האחרון במוסד');
    }

    await User.updateOne({ _id: target._id }, { $set: { status: 'disabled' } });
    res.status(204).end();
  }),
);

export default router;
