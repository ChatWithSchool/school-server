import { Types } from 'mongoose';
import { AttendanceRecord, Grade } from '../../models';
import { toDateOnly } from '../../utils/dateOnly';
import { StudentNote } from './model';

/**
 * The numbers of the S03 summary (StudentSummary in the contract):
 *  - attendanceMonthPercent: the daily attendance (period null) of the current calendar month in
 *    Israel; present and late count as attended. Rounded to a whole percent. null without records.
 *  - gradeAverage: the average of the entered scores (score not null). One decimal. null without scores.
 *  - openNotes: the behavior notes that were not deleted (deletedAt null).
 */

// Rounds a number to the given number of decimals.
const roundTo = (value: number, decimals: number) => {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
};

// Attendance percent of the current month: the first day of the month to today (Israel time).
async function attendanceMonthPercent(institutionId: Types.ObjectId, studentId: Types.ObjectId) {
  const today = toDateOnly(new Date());
  const firstOfMonth = `${today.slice(0, 7)}-01`;
  const [row] = await AttendanceRecord.aggregate<{ total: number; attended: number }>([
    {
      $match: {
        institutionId,
        studentId,
        period: null,
        date: { $gte: firstOfMonth, $lte: today },
      },
    },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        attended: { $sum: { $cond: [{ $in: ['$status', ['present', 'late']] }, 1, 0] } },
      },
    },
  ]);
  return row && row.total ? Math.round((row.attended / row.total) * 100) : null;
}

// The average of the scores that were entered for the student.
async function gradeAverage(institutionId: Types.ObjectId, studentId: Types.ObjectId) {
  const [row] = await Grade.aggregate<{ avg: number | null }>([
    { $match: { institutionId, studentId, score: { $ne: null } } },
    { $group: { _id: null, avg: { $avg: '$score' } } },
  ]);
  return row?.avg == null ? null : roundTo(row.avg, 1);
}

// The three numbers of the summary, read in parallel so the cards load in under a second.
export async function studentSummaryNumbers(
  institutionId: Types.ObjectId,
  studentId: Types.ObjectId,
) {
  const [attendance, average, openNotes] = await Promise.all([
    attendanceMonthPercent(institutionId, studentId),
    gradeAverage(institutionId, studentId),
    StudentNote.countDocuments({ institutionId, studentId, deletedAt: null }),
  ]);
  return { attendanceMonthPercent: attendance, gradeAverage: average, openNotes };
}
