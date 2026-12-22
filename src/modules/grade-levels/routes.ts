import { Router } from 'express';
import { Types } from 'mongoose';
import { authorize } from '../../middleware/authorize';
import { validateBody } from '../../middleware/validate';
import { AcademicYear, Institution, SchoolClass } from '../../models';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { getActiveYearId } from '../../utils/s04';
import { GradeLevel } from './model';
import {
  classNamesOf,
  createInstitutionSchema,
  createStructureSchema,
  type CreateInstitution,
  type CreateStructure,
} from './schema';

const router = Router();

// POST /api/institutions  (I01 · אשף הקמת מוסד)
// Creates the institution with its active school year, as InstitutionInput in the contract describes.
router.post(
  '/institutions',
  authorize('I01', 'write'),
  validateBody(createInstitutionSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as CreateInstitution;
    const institutionId = new Types.ObjectId();

    // The year is saved first, so an institution never exists without its active year.
    const year = await AcademicYear.create({
      institutionId,
      name: body.yearName,
      startDate: new Date(body.yearStartDate),
      endDate: new Date(body.yearEndDate),
      status: 'active',
    });
    try {
      await Institution.create({
        _id: institutionId,
        name: body.name,
        type: body.type,
        activeYearId: year._id,
      });
    } catch (err) {
      await AcademicYear.deleteOne({ _id: year._id, institutionId });
      throw err;
    }

    res.status(201).json({ id: String(institutionId) });
  }),
);

// POST /api/institutions/:id/structure  (I01 · אשף הקמת מוסד: מבנה בית הספר)
// Creates the grade levels and their classes in the active year. The wizard can be opened again from
// the settings, so this only adds what is missing: a class that exists (with its students and
// homeroom teacher) is never changed or deleted, and sending the same body twice changes nothing.
router.post(
  '/institutions/:id/structure',
  authorize('I01', 'write'),
  validateBody(createStructureSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');
    // another institution looks as if it does not exist
    const { institutionId } = req.user!;
    if (id !== institutionId || !(await Institution.exists({ _id: institutionId }))) {
      throw new AppError(404, 'NOT_FOUND', 'המוסד לא נמצא');
    }
    const yearId = await getActiveYearId(institutionId);
    if (!yearId) throw new AppError(404, 'NOT_FOUND', 'לא נמצאה שנת לימודים פעילה');

    const { gradeLevels } = req.body as CreateStructure;
    const classes = gradeLevels.flatMap((level) =>
      classNamesOf(level).map((name) => ({ name, grade: level.name })),
    );

    // A class name is unique in the year: it cannot be used again in a different level.
    // Checked before anything is written.
    const gradeByName = new Map(classes.map((c) => [c.name, c.grade]));
    const existing = await SchoolClass.find({
      institutionId,
      yearId,
      name: { $in: [...gradeByName.keys()] },
    })
      .select('name grade')
      .lean();
    const taken = existing.filter((c) => c.grade !== gradeByName.get(c.name)).map((c) => c.name);
    if (taken.length) {
      throw new AppError(409, 'CONFLICT', `שמות כיתות שכבר קיימים בשכבה אחרת: ${taken.join(', ')}`);
    }

    const existingNames = new Set(existing.map((c) => c.name));
    const missing = classes.filter((c) => !existingNames.has(c.name));
    await SchoolClass.insertMany(missing.map((c) => ({ ...c, institutionId, yearId })));

    for (const level of gradeLevels) {
      // counted and not copied from the body: the level may already have more classes
      const classCount = await SchoolClass.countDocuments({
        institutionId,
        yearId,
        grade: level.name,
      });
      await GradeLevel.updateOne(
        { institutionId, yearId, name: level.name },
        { $set: { order: level.order, classCount } },
        { upsert: true },
      );
    }

    res.status(201).json({ id: institutionId });
  }),
);

export default router;
