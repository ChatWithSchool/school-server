import { AcademicYear, Institution, SchoolClass, Student, User } from '../../models';
import { makeIsraeliId } from '../../seed/core';
import { addDays, toDateOnly } from '../../utils/dateOnly';
import { ClassTransfer } from './model';

/**
 * Demo data for S07: past transfers that end in the student's current class (the core seed sets it).
 * Idempotent: a student has one transfer per effective date.
 */
export async function seed(): Promise<void> {
  const inst = await Institution.findOne({ name: 'בית ספר לדוגמה' });
  if (!inst) return;
  const year = await AcademicYear.findById(inst.activeYearId);
  const author = await User.findOne({ institutionId: inst._id, roles: 'secretary' });
  if (!year || !author) return;

  const classes = await SchoolClass.find({ institutionId: inst._id, yearId: year._id });
  const classId = (name: string) => classes.find((c) => c.name === name)?._id;
  const firstDay = toDateOnly(year.startDate);

  // student = the index in the core seed: 0-7 are in ז1, 16-27 in ח1
  const items = [
    // two transfers, there and back: a history with more than one row
    { student: 1, from: 'ז1', to: 'ז2', day: 7, reason: 'בקשת ההורים' },
    { student: 1, from: 'ז2', to: 'ז1', day: 28, reason: 'חזרה לכיתה הקודמת' },
    // no reason
    { student: 17, from: 'ח2', to: 'ח1', day: 14, reason: null },
    // from another grade
    { student: 18, from: 'ז1', to: 'ח1', day: 10, reason: 'קידום לשכבה ח' },
  ];
  for (const t of items) {
    const student = await Student.findOne({
      institutionId: inst._id,
      nationalId: makeIsraeliId(t.student + 1),
    });
    const fromClassId = classId(t.from);
    const toClassId = classId(t.to);
    if (!student || !fromClassId || !toClassId) continue;
    await ClassTransfer.updateOne(
      { institutionId: inst._id, studentId: student._id, effectiveDate: addDays(firstDay, t.day) },
      { $set: { fromClassId, toClassId, reason: t.reason, transferredBy: author._id } },
      { upsert: true },
    );
  }
}
