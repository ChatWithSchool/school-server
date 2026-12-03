import { Institution } from '../../models';
import { VisibilitySetting } from './model';

/** Demo data for A09. Idempotent: running it twice does not create duplicates. */
export async function seed(): Promise<void> {
  const inst = await Institution.findOne({ name: 'בית ספר לדוגמה' });
  if (!inst) return;

  const defaults = [
    { infoType: 'attendance', parent: true, student: true, teacher: true },
    { infoType: 'grades', parent: true, student: true, teacher: true },
    { infoType: 'notes', parent: true, student: false, teacher: true },
    { infoType: 'timetable', parent: true, student: true, teacher: true },
  ];

  for (const d of defaults) {
    await VisibilitySetting.updateOne(
      { institutionId: inst._id, infoType: d.infoType },
      { $setOnInsert: { parent: d.parent, student: d.student, teacher: d.teacher } },
      { upsert: true },
    );
  }
}