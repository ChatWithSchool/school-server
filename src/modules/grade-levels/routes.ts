import { Router } from 'express';
import { authorize } from '../../middleware/authorize';
import { asyncHandler } from '../../utils/asyncHandler';
import { AppError } from '../../utils/AppError';
import { getActiveYearId } from '../../utils/s04';
import { GradeLevel } from './model';

const router = Router();

// GET /api/grade-levels   (I01 · אשף הקמת מוסד: מבנה בית הספר)
// Server A: the levels the wizard already created for the active year, as GradeLevelList ({ items }).
router.get(
  '/grade-levels',
  authorize('I01', 'read'),
  asyncHandler(async (req, res) => {
    const institutionId = req.user!.institutionId;
    const yearId = await getActiveYearId(institutionId);
    if (!yearId) throw new AppError(404, 'NOT_FOUND', 'לא נמצאה שנת לימודים פעילה');

    const levels = await GradeLevel.find({ institutionId, yearId }).sort({ order: 1 }).lean();
    res.json({
      items: levels.map((level) => ({
        id: String(level._id),
        name: level.name,
        order: level.order,
        classCount: level.classCount,
      })),
    });
  }),
);

export default router;
