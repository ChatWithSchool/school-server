import type { StudentInput } from './schema';

// פונקציות עזר לכתיבה של תלמיד (POST ו-PUT).
// הן לא פונות למסד הנתונים, ולכן אפשר לבדוק אותן בלי DB (studentUpdate.test.ts).

type Guardian = StudentInput['guardians'][number];

/**
 * בונה את העדכון של PUT. PUT מחליף את כל הרשומה:
 * - $set לכל שדה שיש לו ערך
 * - $unset לשדות רשות שלא נשלחו (birthDate, address, notes), כדי למחוק את הערך הישן.
 * בלי $unset הערך הישן היה נשאר, כי Mongoose מדלג על undefined בתוך $set.
 */
export function buildStudentUpdate(body: StudentInput) {
  const $set: Record<string, unknown> = {
    firstName: body.firstName,
    lastName: body.lastName,
    nationalId: body.nationalId,
    classId: body.classId,
    guardians: body.guardians,
    tags: body.tags,
  };
  const $unset: Record<string, ''> = {};

  if (body.birthDate) {
    $set.birthDate = new Date(body.birthDate);
  } else {
    $unset.birthDate = '';
  }

  if (body.address) {
    $set.address = body.address;
  } else {
    $unset.address = '';
  }

  if (body.notes) {
    $set.notes = body.notes;
  } else {
    $unset.notes = '';
  }

  return Object.keys($unset).length > 0 ? { $set, $unset } : { $set };
}

/**
 * ב-POST מתעלמים מ-userId של ההורים.
 * קישור הורה למשתמש נעשה רק במסך A08, לא מהטופס.
 */
export function removeGuardianUserIds(guardians: Guardian[]): Guardian[] {
  return guardians.map((guardian) => {
    const copy = { ...guardian };
    delete copy.userId;
    return copy;
  });
}

/**
 * ב-PUT מקבלים userId רק אם ההורה הזה כבר מקושר לתלמיד במסד הנתונים.
 * מחזירה את המיקומים (index) של ההורים שנשלחו עם userId שלא קיים אצל התלמיד.
 * רשימה ריקה = הכול תקין.
 */
export function findUnknownGuardianUserIds(
  guardians: Guardian[],
  existingGuardians: { userId?: unknown }[],
): number[] {
  const knownUserIds = new Set(
    existingGuardians.filter((g) => g.userId).map((g) => String(g.userId)),
  );

  const unknownIndexes: number[] = [];
  guardians.forEach((guardian, index) => {
    if (guardian.userId && !knownUserIds.has(guardian.userId)) {
      unknownIndexes.push(index);
    }
  });
  return unknownIndexes;
}
