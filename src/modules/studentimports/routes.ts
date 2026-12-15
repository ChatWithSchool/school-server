import { Router } from 'express';
import type { Types } from 'mongoose';
import { authorize } from '../../middleware/authorize';
import { validateBody } from '../../middleware/validate';
import { Student } from '../../models';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { checkFile, type CheckedFile, type ValidRow } from './check';
import { ImportJob, type ImportJobDoc } from './model';
import { importCommitSchema, importFileSchema, type ImportCommit, type ImportFile } from './schema';

const router = Router();

/** The ImportJob of the contract. */
const toJob = (job: ImportJobDoc & { _id: Types.ObjectId }) => ({
  id: String(job._id),
  fileName: job.fileName,
  status: job.status,
  totalRows: job.totalRows,
  toCreate: job.toCreate,
  toUpdate: job.toUpdate,
  errors: job.errors.map(({ row, field, message }) => ({ row, field, message })),
  committedAt: job.committedAt ?? null,
  createdAt: job.createdAt,
});

const counts = ({ totalRows, valid, errors }: CheckedFile) => ({
  totalRows,
  toCreate: valid.filter((r) => !r.studentId).length,
  toUpdate: valid.filter((r) => r.studentId).length,
  errors,
});

/** Writes the valid rows in one request. Only the fields of the file are changed in a student. */
async function saveStudents(rows: ValidRow[], institutionId: string): Promise<void> {
  if (!rows.length) return;
  await Student.bulkWrite(
    rows.map(({ studentId, nationalId, fields }) => ({
      updateOne: {
        // upsert by national id: running the same file again never creates a student twice
        filter: studentId ? { _id: studentId, institutionId } : { institutionId, nationalId },
        update: { $set: fields },
        upsert: !studentId,
      },
    })),
    { ordered: false },
  );
}

// POST /api/students/import/validate: checks the file and saves the report. No student is changed.
router.post(
  '/students/import/validate',
  authorize('S05', 'write'),
  validateBody(importFileSchema),
  asyncHandler(async (req, res) => {
    const { fileName, csv } = req.body as ImportFile;
    const institutionId = req.user!.institutionId;
    const checked = await checkFile(csv, institutionId);
    const { _id } = await ImportJob.create({
      ...counts(checked),
      institutionId,
      createdBy: req.user!.id,
      fileName,
      status: 'validated',
    });
    res.json(toJob((await ImportJob.findById(_id).lean())!));
  }),
);

// POST /api/students/import/commit: checks the file again and imports the valid rows.
router.post(
  '/students/import/commit',
  authorize('S05', 'write'),
  validateBody(importCommitSchema),
  asyncHandler(async (req, res) => {
    const { jobId, csv } = req.body as ImportCommit;
    const institutionId = req.user!.institutionId;
    const job = await ImportJob.findOne({ _id: jobId, institutionId }).lean();
    if (!job) throw new AppError(404, 'NOT_FOUND', 'הייבוא לא נמצא, יש להעלות את הקובץ מחדש');
    const conflict = new AppError(409, 'CONFLICT', 'הייבוא הזה כבר בוצע או בוטל');
    if (job.status !== 'validated') throw conflict;

    const checked = await checkFile(csv, institutionId);
    // the status in the filter: of two commits sent together (a double click), only one continues
    const committed = await ImportJob.findOneAndUpdate(
      { _id: jobId, institutionId, status: 'validated' },
      { $set: { ...counts(checked), status: 'committed', committedAt: new Date() } },
      { new: true },
    ).lean();
    if (!committed) throw conflict;
    try {
      await saveStudents(checked.valid, institutionId);
    } catch (err) {
      // open the job again, so the user can retry. Rows that were saved become updates.
      await ImportJob.updateOne(
        { _id: jobId, institutionId },
        { $set: { status: 'validated', committedAt: null } },
      );
      throw err;
    }
    res.json(toJob(committed));
  }),
);

export default router;
