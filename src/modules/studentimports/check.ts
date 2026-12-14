import type { Types } from 'mongoose';
import { Institution, SchoolClass, Student } from '../../models';
import { AppError } from '../../utils/AppError';
import { DATE_ONLY } from '../../utils/dateOnly';
import { isValidIsraeliId } from '../../utils/israeliId';
import { readStudentRows } from './csv';

/** Keeps the report inside one MongoDB document (16MB). No school has this many students. */
export const MAX_ROWS = 5000;

export type RowError = { row: number; field: string; message: string };
export type ValidRow = {
  /** null = a new student */
  studentId: Types.ObjectId | null;
  nationalId: string;
  fields: { firstName: string; lastName: string; classId: Types.ObjectId; birthDate?: Date };
};
export type CheckedFile = { totalRows: number; valid: ValidRow[]; errors: RowError[] };

const fileError = (message: string) =>
  new AppError(400, 'VALIDATION_ERROR', message, [{ field: 'csv', message }]);

/** The day as a Date, or null when it is not a real day (2013-02-31). */
function parseDay(day: string): Date | null {
  const d = new Date(`${day}T00:00:00Z`);
  const real = DATE_ONLY.test(day) && !Number.isNaN(d.getTime()) && d.toISOString().startsWith(day);
  return real ? d : null;
}

/** Checks every row against the rules and the database. Used by validate, and again by commit. */
export async function checkFile(csv: string, institutionId: string): Promise<CheckedFile> {
  const { rows, missing } = readStudentRows(csv);
  if (missing.length) throw fileError(`חסרות עמודות בקובץ: ${missing.join(', ')}`);
  if (!rows.length) throw fileError('אין בקובץ שורות תלמידים');
  if (rows.length > MAX_ROWS) throw fileError(`אפשר לייבא עד ${MAX_ROWS} תלמידים בקובץ אחד`);

  // two queries for the whole file, not one for each row
  // an id may be saved with or without its leading zeros
  const ids = rows.flatMap(({ nationalId: id }) => [id.padStart(9, '0'), id.replace(/^0+/, '')]);
  const inst = await Institution.findById(institutionId).select('activeYearId').lean();
  const [classes, students] = await Promise.all([
    SchoolClass.find({ institutionId, yearId: inst?.activeYearId }).select('name').lean(),
    Student.find({ institutionId, nationalId: { $in: ids } })
      .select('nationalId deletedAt')
      .lean(),
  ]);
  const classByName = new Map(classes.map((c) => [c.name, c._id]));
  const studentById = new Map(students.map((s) => [s.nationalId.padStart(9, '0'), s]));

  const errors: RowError[] = [];
  const valid: ValidRow[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const before = errors.length;
    // the messages never include the value itself: no student details in the report
    const add = (field: string, message: string) => errors.push({ row: r.row, field, message });
    const nationalId = r.nationalId.padStart(9, '0');
    const existing = studentById.get(nationalId);
    const classId = classByName.get(r.className);
    const birthDate = r.birthDate ? parseDay(r.birthDate) : undefined;

    if (!r.firstName) add('firstName', 'חסר שם פרטי');
    if (!r.lastName) add('lastName', 'חסר שם משפחה');
    if (!r.nationalId) add('nationalId', 'חסרה תעודת זהות');
    else if (!isValidIsraeliId(r.nationalId)) add('nationalId', 'תעודת זהות לא תקינה');
    else if (seen.has(nationalId)) add('nationalId', 'תעודת הזהות מופיעה פעמיים בקובץ');
    else if (existing?.deletedAt) add('nationalId', 'התלמיד נמחק מהמערכת');
    if (!r.className) add('className', 'חסרה כיתה');
    else if (!classId) add('className', 'כיתה לא קיימת');
    if (birthDate === null) add('birthDate', 'תאריך בפורמט YYYY-MM-DD');

    if (r.nationalId) seen.add(nationalId);
    if (errors.length > before || !classId) continue;
    valid.push({
      studentId: existing?._id ?? null,
      nationalId,
      fields: {
        firstName: r.firstName,
        lastName: r.lastName,
        classId,
        ...(birthDate ? { birthDate } : {}), // an empty cell does not erase a saved date
      },
    });
  }
  return { totalRows: rows.length, valid, errors };
}
