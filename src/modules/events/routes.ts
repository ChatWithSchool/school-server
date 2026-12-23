import { Router } from 'express';
import { Types } from 'mongoose';
import { authorize } from '../../middleware/authorize';
import { validateBody } from '../../middleware/validate';
import { SchoolEvent } from '../../models';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { getActiveYearId } from '../../utils/s04';
import { eventInputSchema, eventsQuerySchema, type EventInput } from './schema';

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

// POST /api/events
// The event belongs to the active year. Its gradeLevels say who it is for (empty = everyone):
// the readers of the collection use them, so an event of one level never touches the others.
router.post(
  '/events',
  authorize('I07', 'write'),
  validateBody(eventInputSchema),
  asyncHandler(async (req, res) => {
    const { institutionId } = req.user!;
    const yearId = await getActiveYearId(institutionId);
    if (!yearId) throw new AppError(404, 'NOT_FOUND', 'לא נמצאה שנת לימודים פעילה');

    const created = await SchoolEvent.create({
      ...(req.body as EventInput),
      institutionId,
      yearId,
    });
    res.status(201).json({ id: String(created._id) });
  }),
);

// PUT /api/events/:id
// PUT replaces every field of the contract. The institution and the year of the event stay as they are.
router.put(
  '/events/:id',
  authorize('I07', 'write'),
  validateBody(eventInputSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');
    const updated = await SchoolEvent.findOneAndUpdate(
      { _id: id, institutionId: req.user!.institutionId },
      { $set: req.body as EventInput },
      { new: true },
    );
    if (!updated) throw new AppError(404, 'NOT_FOUND', 'האירוע לא נמצא');
    res.status(204).end();
  }),
);

// DELETE /api/events/:id
router.delete(
  '/events/:id',
  authorize('I07', 'write'),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');
    const removed = await SchoolEvent.findOneAndDelete({
      _id: id,
      institutionId: req.user!.institutionId,
    });
    if (!removed) throw new AppError(404, 'NOT_FOUND', 'האירוע לא נמצא');
    res.status(204).end();
  }),
);

export default router;
