import { Router } from 'express';
import { Types } from 'mongoose';
import { authorize } from '../../middleware/authorize';
import { validateBody } from '../../middleware/validate';
import { AcademicYear, Institution, SchoolClass, Student } from '../../models';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { toDateOnly } from '../../utils/dateOnly';
import { ClassTransfer } from './model';
import { studentTransferSchema, type StudentTransfer } from './schema';

const router = Router();

/** A rule that depends on the data, in the same format as validateBody (the form shows it by field). */
const fieldError = (field: string, message: string) =>
  new AppError(400, 'VALIDATION_ERROR', message, [{ field, message }]);

// POST /api/students/:id/transfer
router.post(
  '/students/:id/transfer',
  authorize('S07', 'write'),
  validateBody(studentTransferSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה לא תקין');
    const institutionId = req.user!.institutionId;
    const body = req.body as StudentTransfer;

    const student = await Student.findOne({ _id: id, institutionId, deletedAt: null }).lean();
    if (!student) throw new AppError(404, 'NOT_FOUND', 'התלמיד לא נמצא');
    if (!student.classId) throw fieldError('toClassId', 'התלמיד עוד לא משובץ לכיתה');

    // Only a class of the active year: a student does not move to a class of a past year.
    const institution = await Institution.findById(institutionId).select('activeYearId').lean();
    const [from, to, year] = await Promise.all([
      SchoolClass.findOne({ _id: student.classId, institutionId }).lean(),
      SchoolClass.findOne({
        _id: body.toClassId,
        institutionId,
        yearId: institution?.activeYearId,
      }).lean(),
      AcademicYear.findOne({ _id: institution?.activeYearId, institutionId }).lean(),
    ]);
    if (!to || !year) throw new AppError(404, 'NOT_FOUND', 'הכיתה לא נמצאה');

    if (String(to._id) === String(student.classId)) {
      throw fieldError('toClassId', 'התלמיד כבר בכיתה הזו');
    }
    if (from?.grade !== to.grade && !body.confirmGradeChange) {
      throw fieldError('confirmGradeChange', 'העברה לכיתה בשכבה אחרת דורשת אישור מפורש');
    }
    if (body.effectiveDate < toDateOnly(year.startDate)) {
      throw fieldError('effectiveDate', 'תאריך התחולה לא יכול להיות לפני תחילת השנה');
    }
    // Version 1 has no scheduled transfer: the student moves now, so the date cannot be in the future.
    if (body.effectiveDate > toDateOnly(new Date())) {
      throw fieldError('effectiveDate', 'תאריך התחולה לא יכול להיות אחרי היום');
    }

    // The old classId in the filter: of two transfers sent together, only one succeeds.
    const moved = await Student.updateOne(
      { _id: id, institutionId, deletedAt: null, classId: student.classId },
      { $set: { classId: to._id } },
    );
    if (!moved.matchedCount) {
      throw fieldError('toClassId', 'הכיתה של התלמיד השתנתה בינתיים, יש לרענן ולנסות שוב');
    }
    try {
      await ClassTransfer.create({
        institutionId,
        studentId: student._id,
        fromClassId: student.classId,
        toClassId: to._id,
        effectiveDate: body.effectiveDate,
        reason: body.reason ?? null,
        transferredBy: req.user!.id,
      });
    } catch (err) {
      // No move without a history record: put the student back.
      await Student.updateOne(
        { _id: id, institutionId, classId: to._id },
        { $set: { classId: student.classId } },
      );
      throw err;
    }
    res.status(204).end();
  }),
);

export default router;
