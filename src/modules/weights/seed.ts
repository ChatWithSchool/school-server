import { Types } from 'mongoose';
import { AcademicYear, Institution, Subject } from '../../models';
import { GradingWeight } from './model';

type WeightType = 'exam' | 'quiz' | 'assignment';
type Row = {
  term: 0 | 1 | null; // index into the year's terms, or null = the whole year
  gradeLevel: string;
  subject: string; // Subject.code
  weights: [WeightType, number][];
};

// Covers the screen's states: a full table (3 types), a partial one (2 types), a single type,
// year-level weights (termId null), and grade/subject/term combinations with no weights at all.
const ROWS: Row[] = [
  {
    term: null,
    gradeLevel: 'ח',
    subject: 'MATH',
    weights: [
      ['exam', 60],
      ['quiz', 20],
      ['assignment', 20],
    ],
  },
  {
    term: 0,
    gradeLevel: 'ח',
    subject: 'MATH',
    weights: [
      ['exam', 50],
      ['quiz', 30],
      ['assignment', 20],
    ],
  },
  {
    term: 1,
    gradeLevel: 'ח',
    subject: 'MATH',
    weights: [
      ['exam', 70],
      ['quiz', 10],
      ['assignment', 20],
    ],
  },
  {
    term: 0,
    gradeLevel: 'ח',
    subject: 'HEB',
    weights: [
      ['exam', 70],
      ['assignment', 30],
    ],
  },
  {
    term: 0,
    gradeLevel: 'ז',
    subject: 'ENG',
    weights: [
      ['exam', 50],
      ['quiz', 25],
      ['assignment', 25],
    ],
  },
  { term: 1, gradeLevel: 'ט', subject: 'SCI', weights: [['exam', 100]] },
];

/** Demo weights for G06. Idempotent: upsert by the natural key (year, term, grade level, subject). */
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

  const subjects = await Subject.find({ institutionId: inst._id }).select('_id code').lean();
  const subjectIds = new Map(subjects.map((s) => [s.code, s._id]));

  for (const row of ROWS) {
    const subjectId = subjectIds.get(row.subject);
    if (!subjectId) continue;
    let termId: Types.ObjectId | null = null;
    if (row.term !== null) {
      const term = terms[row.term];
      if (!term) continue; // the terms seed did not run: keep only the year-level rows
      termId = term._id;
    }
    await GradingWeight.updateOne(
      { yearId: year._id, termId, gradeLevel: row.gradeLevel, subjectId },
      {
        $set: {
          institutionId: inst._id,
          weights: row.weights.map(([type, percent]) => ({ type, percent })),
        },
      },
      { upsert: true },
    );
  }
}
