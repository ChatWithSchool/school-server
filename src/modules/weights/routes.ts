import { Router } from 'express';
import { authorize } from '../../middleware/authorize';
import { AcademicYear } from '../../models';
import { asyncHandler } from '../../utils/asyncHandler';
import { GradingWeight } from './model';

const router = Router();

// GET /api/grading/weights
// The contract returns GradingWeightList ({ items }), without paging: the weights of the active year.
router.get(
  '/grading/weights',
  authorize('G06', 'read'),
  asyncHandler(async (req, res) => {
    const institutionId = req.user!.institutionId;
    const year = await AcademicYear.findOne({ institutionId, status: 'active' })
      .select('_id')
      .lean();
    if (!year) {
      res.json({ items: [] });
      return;
    }

    const rows = await GradingWeight.find({ institutionId, yearId: year._id })
      .sort({ gradeLevel: 1, subjectId: 1, termId: 1 })
      .lean();

    const items = rows.map((w) => ({
      id: String(w._id),
      termId: w.termId ? String(w.termId) : null,
      gradeLevel: w.gradeLevel,
      subjectId: String(w.subjectId),
      weights: w.weights.map((x) => ({ type: x.type, percent: x.percent })),
    }));
    res.json({ items });
  }),
);

export default router;
