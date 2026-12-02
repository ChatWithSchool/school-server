import { Router } from 'express';
import { authorize } from '../../middleware/authorize';
import { asyncHandler } from '../../utils/asyncHandler';
import { Role, User } from '../../models';
import { VisibilitySetting } from './model';

const router = Router();

// GET /api/roles
router.get(
  '/roles',
  authorize('A09', 'read'),
  asyncHandler(async (req, res) => {
    const institutionId = req.user!.institutionId;
    const roles = await Role.find({ institutionId }).sort({ builtIn: -1, name: 1 }).lean();

    const counts = await Promise.all(
      roles.map((r) => User.countDocuments({ institutionId, roles: r.key })),
    );

    const items = roles.map((r, i) => ({
      id: String(r._id),
      key: r.key,
      name: r.name,
      builtIn: r.builtIn ?? false,
      userCount: counts[i],
    }));

    res.json({ items });
  }),
);

// GET /api/settings/visibility
router.get(
  '/settings/visibility',
  authorize('A09', 'read'),
  asyncHandler(async (req, res) => {
    const settings = await VisibilitySetting.find({ institutionId: req.user!.institutionId })
      .sort({ infoType: 1 })
      .lean();

    const items = settings.map((s) => ({
      id: String(s._id),
      infoType: s.infoType,
      parent: s.parent,
      student: s.student,
      teacher: s.teacher,
    }));

    res.json({ items });
  }),
);

export default router;