import { AcademicYear, Institution } from '../../models';
import { INSTITUTION_NAME } from '../../seed/core';
import { GradeLevel } from './model';

/**
 * Demo data for I01: a full elementary-to-high-school ladder with different class counts, so the
 * wizard preview shows a realistic tree. Idempotent: running it twice changes nothing.
 */
export async function seed(): Promise<void> {
  const inst = await Institution.findOne({ name: INSTITUTION_NAME });
  if (!inst) return;

  const year = await AcademicYear.findOne({ institutionId: inst._id, status: 'active' });
  if (!year) return;

  const items = [
    { name: 'ז׳', order: 7, classCount: 3 },
    { name: 'ח׳', order: 8, classCount: 3 },
    { name: 'ט׳', order: 9, classCount: 2 },
    { name: 'י׳', order: 10, classCount: 2 },
    { name: 'י״א', order: 11, classCount: 2 },
    { name: 'י״ב', order: 12, classCount: 1 },
  ];

  for (const level of items) {
    await GradeLevel.updateOne(
      { institutionId: inst._id, yearId: year._id, name: level.name },
      { $set: { ...level, institutionId: inst._id, yearId: year._id } },
      { upsert: true },
    );
  }
}
