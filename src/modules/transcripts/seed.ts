import { Types } from 'mongoose';
import { AcademicYear, Institution, SchoolClass, Student, Subject, User } from '../../models';
import { Transcript } from './model';

type Row = {
  className: string;
  student: number; // index of the student in the class, by nationalId
  term: 0 | 1; // index into the year's terms
  version: number;
  homeroomNote: string | null;
  missing?: string; // Subject.code whose finalScore is null (grades missing)
};

// Covers the screen's states: a report card, a regenerated one (version 2), a subject without a
// final score, a second term, a student of another class (for the homeroom scope),
// and students with no report card at all (every student not listed here).
const ROWS: Row[] = [
  { className: 'ח1', student: 0, term: 0, version: 1, homeroomNote: 'תלמיד מתמיד ומשקיע' },
  {
    className: 'ח1',
    student: 0,
    term: 0,
    version: 2,
    homeroomNote: 'תלמיד מתמיד ומשקיע. שיפור יפה במתמטיקה',
  },
  { className: 'ח1', student: 1, term: 0, version: 1, homeroomNote: null },
  { className: 'ח1', student: 2, term: 0, version: 1, homeroomNote: null, missing: 'ENG' },
  { className: 'ח1', student: 3, term: 0, version: 1, homeroomNote: 'משתתפת יפה בשיעורים' },
  { className: 'ח1', student: 3, term: 1, version: 1, homeroomNote: 'ממשיכה להתקדם' },
  { className: 'ח2', student: 0, term: 0, version: 1, homeroomNote: null },
];

/** Deterministic score in 55..100 from the row and the subject position. */
const scoreFor = (rowIndex: number, subjectIndex: number) =>
  55 + ((rowIndex * 13 + subjectIndex * 7) % 46);

/** Demo report cards for G07. Idempotent: upsert by the natural key (student, term, version). */
export async function seed(): Promise<void> {
  const inst = await Institution.findOne({ name: 'בית ספר לדוגמה' }).select('_id').lean();
  if (!inst) return;
  const year = await AcademicYear.findOne({ institutionId: inst._id, status: 'active' })
    .select('_id')
    .lean();
  if (!year) return;

  // Terms belong to another module (I03), so they are read from the collection, not imported.
  const terms = await Institution.db!.collection<{ _id: Types.ObjectId }>('terms')
    .find({ institutionId: inst._id, yearId: year._id })
    .project<{ _id: Types.ObjectId }>({ _id: 1 })
    .sort({ startDate: 1 })
    .toArray();
  if (terms.length === 0) return; // termId is required: nothing to seed without the terms seed

  const manager = await User.findOne({ institutionId: inst._id, roles: 'management' })
    .sort({ _id: 1 })
    .select('_id')
    .lean();
  if (!manager) return;

  for (let i = 0; i < ROWS.length; i++) {
    const row = ROWS[i];
    const term = terms[row.term];
    if (!term) continue;
    const cls = await SchoolClass.findOne({
      institutionId: inst._id,
      yearId: year._id,
      name: row.className,
    })
      .select('_id grade')
      .lean();
    if (!cls) continue;
    const student = await Student.findOne({
      institutionId: inst._id,
      classId: cls._id,
      deletedAt: null,
    })
      .sort({ nationalId: 1 })
      .skip(row.student)
      .select('_id')
      .lean();
    if (!student) continue;
    const subjects = await Subject.find({ institutionId: inst._id, grades: cls.grade })
      .sort({ code: 1 })
      .select('_id code')
      .lean();

    await Transcript.updateOne(
      { studentId: student._id, termId: term._id, version: row.version },
      {
        $set: {
          institutionId: inst._id,
          classId: cls._id,
          homeroomNote: row.homeroomNote,
          generatedBy: manager._id,
          subjects: subjects.map((s, j) => ({
            subjectId: s._id,
            finalScore: s.code === row.missing ? null : scoreFor(i, j),
          })),
        },
      },
      { upsert: true },
    );
  }
}
