import { Institution, SchoolClass, Student, User } from '../../models';
import { StudentNote, type NoteSeverity, type NoteType } from './model';

type Author = 'homeroom' | 'management' | 'teacher';
type Template = {
  /** yyyy-MM-dd; the note is created at 08:00 UTC that day */
  day: string;
  type: NoteType;
  severity: NoteSeverity | null;
  text: string;
  visibleToParent: boolean;
  author: Author;
  deleted?: { day: string; reason: string };
};

/** Every state of the screen: all three types, all severities and none, visible and hidden from the parent, a soft-deleted note. */
const NOTES: Template[] = [
  {
    day: '2026-10-16',
    type: 'positive',
    severity: null,
    text: 'השתתף באופן פעיל בדיון הכיתתי.',
    visibleToParent: true,
    author: 'homeroom',
  },
  {
    day: '2026-10-14',
    type: 'discipline',
    severity: 'medium',
    text: 'אי-קיום כללי הכיתה במהלך השיעור.',
    visibleToParent: false,
    author: 'teacher',
  },
  {
    day: '2026-10-09',
    type: 'positive',
    severity: null,
    text: 'עזר לחבר לכיתה שהתקשה בשיעור.',
    visibleToParent: true,
    author: 'management',
  },
  {
    day: '2026-10-02',
    type: 'discipline',
    severity: 'high',
    text: 'פגיעה בציוד בית הספר. נוצר קשר עם ההורים.',
    visibleToParent: true,
    author: 'homeroom',
  },
  {
    day: '2026-09-25',
    type: 'discipline',
    severity: 'low',
    text: 'איחור חוזר לשיעור הראשון.',
    visibleToParent: false,
    author: 'teacher',
  },
  {
    day: '2026-09-18',
    type: 'other',
    severity: null,
    text: 'שיחה עם התלמיד על ההסתגלות לכיתה.',
    visibleToParent: false,
    author: 'homeroom',
  },
  {
    day: '2026-09-10',
    type: 'other',
    severity: 'low',
    text: 'הערה שנרשמה בטעות.',
    visibleToParent: false,
    author: 'homeroom',
    deleted: { day: '2026-09-11', reason: 'נרשמה בטעות על תלמיד אחר' },
  },
];

/**
 * Demo data. For every class (students ordered by national id):
 *  - the 1st student: all the notes above (six visible and one soft-deleted)
 *  - the 2nd student: the first three notes
 *  - the 3rd student: no notes (the empty state)
 * Idempotent: upserts by student + creation time + text, so `npm run seed` again changes nothing.
 */
export async function seed(): Promise<void> {
  const inst = await Institution.findOne({ name: 'בית ספר לדוגמה' });
  if (!inst) return;
  const manager = await User.findOne({ institutionId: inst._id, roles: 'management' });
  if (!manager) return;
  const teacher = await User.findOne({ institutionId: inst._id, roles: 'teacher' }).sort({
    _id: 1,
  });

  const classes = await SchoolClass.find({ institutionId: inst._id }).sort({ name: 1 });
  for (const cls of classes) {
    const students = await Student.find({ institutionId: inst._id, classId: cls._id })
      .sort({ nationalId: 1 })
      .limit(3);
    const authorOf = (a: Author) =>
      a === 'management'
        ? manager._id
        : a === 'teacher'
          ? (teacher?._id ?? cls.homeroomTeacherId ?? manager._id)
          : (cls.homeroomTeacherId ?? manager._id);

    const plan: [number, Template[]][] = [
      [0, NOTES],
      [1, NOTES.slice(0, 3)],
    ];
    for (const [index, templates] of plan) {
      const student = students[index];
      if (!student) continue;
      for (const t of templates) {
        const createdAt = new Date(`${t.day}T08:00:00.000Z`);
        await StudentNote.updateOne(
          { institutionId: inst._id, studentId: student._id, createdAt, text: t.text },
          {
            $setOnInsert: {
              authorId: authorOf(t.author),
              type: t.type,
              severity: t.severity,
              visibleToParent: t.visibleToParent,
              deletedAt: t.deleted ? new Date(`${t.deleted.day}T09:00:00.000Z`) : null,
              deleteReason: t.deleted?.reason ?? null,
              updatedAt: createdAt,
            },
          },
          // timestamps off: createdAt is fixed above, so the seed always gives the same data
          { upsert: true, timestamps: false },
        );
      }
    }
  }
}
