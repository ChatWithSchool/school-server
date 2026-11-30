import { Router } from 'express';
import { authorize } from '../../middleware/authorize';
import { SchoolEvent } from '../../models';
import { asyncHandler } from '../../utils/asyncHandler';
import { eventsQuerySchema } from './schema';

const router = Router();

// GET /api/events?from=YYYY-MM-DD&to=YYYY-MM-DD   (I07 · יומן אירועים בית ספרי)
// Response shape: SchoolEventList in openapi.yaml — { items: SchoolEvent[] }, by start date.
// With a range, an event is returned when it overlaps it (it may start before `from`).
router.get(
  '/events',
  authorize('I07', 'read'),
  asyncHandler(async (req, res) => {
    const { from, to } = eventsQuerySchema.parse(req.query);
    const filter: Record<string, unknown> = { institutionId: req.user!.institutionId };

    if (from && to) {
      filter.startDate = { $lte: to };
      filter.endDate = { $gte: from };
    } else if (from) {
      filter.endDate = { $gte: from };
    } else if (to) {
      filter.startDate = { $lte: to };
    }

    const events = await SchoolEvent.find(filter).sort({ startDate: 1, title: 1 }).lean();
    res.json({
      items: events.map((e) => ({
        id: String(e._id),
        title: e.title,
        type: e.type,
        startDate: e.startDate,
        endDate: e.endDate,
        gradeLevels: e.gradeLevels ?? [],
      })),
    });
  }),
);

export default router;
