import { Router } from 'express';
import { authorize } from '../../middleware/authorize';
import { asyncHandler } from '../../utils/asyncHandler';
import { parsePagination, toPage } from '../../utils/pagination';
import { User } from '../../models';

const router = Router();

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
      User.find(filter).sort({ lastName: 1 }).skip(skip).limit(size).lean(),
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

export default router;