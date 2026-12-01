import { AcademicYear, Institution } from '../../models';
import { INSTITUTION_NAME } from '../../seed/core';
import { GradeLevel } from './model';

/**
 * Demo data for I01: the grade levels created by the institution structure wizard.
 * classCount must match the existing core classes for each level.
 */
export async function seed(): Promise<void> {
  const inst = await Institution.findOne({ name: INSTITUTION_NAME });
  if (!inst) return;

  const year = await AcademicYear.findOne({ institutionId: inst._id, status: 'active' });
  if (!year) return;

  const items = [
    { name: 'ז', order: 7, classCount: 2 },
    { name: 'ח', order: 8, classCount: 3 },
    { name: 'ט', order: 9, classCount: 1 },
  ];

  await GradeLevel.deleteMany({
    institutionId: inst._id,
    yearId: year._id,
    name: { $nin: items.map((level) => level.name) },
  });

  for (const level of items) {
    await GradeLevel.updateOne(
      { institutionId: inst._id, yearId: year._id, name: level.name },
      { $set: { ...level, institutionId: inst._id, yearId: year._id } },
      { upsert: true },
    );
  }
}
