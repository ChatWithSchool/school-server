import { Institution, SchoolClass, Student } from '../../models';
import { makeIsraeliId } from '../../seed/core';
import { stuFirst, stuLast } from '../../seed/names';

const EXTRA_STUDENTS = 160;
const FIRST_INDEX = 1000; // far from the core seed indexes (0-59), so IDs never collide

/** Demo data for S10 (bulk actions): enough students to trigger the "over 200" confirmation. Idempotent. */
export async function seed(): Promise<void> {
  const inst = await Institution.findOne({ name: 'בית ספר לדוגמה' });
  if (!inst) return;

  const classes = await SchoolClass.find({ institutionId: inst._id }).sort({ name: 1 });
  if (classes.length === 0) return;

  for (let k = 0; k < EXTRA_STUDENTS; k++) {
    const i = FIRST_INDEX + k;
    await Student.updateOne(
      { institutionId: inst._id, nationalId: makeIsraeliId(i + 1) },
      {
        $set: {
          firstName: stuFirst(i),
          lastName: stuLast(i),
          classId: classes[k % classes.length]._id,
          tags: k % 7 === 3 ? ['מעקב'] : [],
          status: 'active',
        },
      },
      { upsert: true },
    );
  }
}