import { Router } from 'express';
import mongoose, { Types } from 'mongoose';
import { z } from 'zod';
import {
  AcademicYear,
  Assessment,
  Grade,
  SchoolClass,
  Student,
  Subject,
  TeachingAssignment,
} from '../../models';
import { authorize } from '../../middleware/authorize';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';

const router = Router();

const querySchema = z.object({
  termId: z
    .string()
    .refine((v) => Types.ObjectId.isValid(v), 'מזהה מחצית לא תקין')
    .optional(),
});

type TermDates = { _id: Types.ObjectId; startDate: string; endDate: string };

/**
 * The term, read straight from the `terms` collection: the Term model belongs to the terms
 * module (I03), and a module does not import another module's code.
 */
const findTerm = (termId: string, institutionId: string) =>
  mongoose.connection
    .collection<TermDates>('terms')
    .findOne(
      { _id: new Types.ObjectId(termId), institutionId: new Types.ObjectId(institutionId) },
      { projection: { startDate: 1, endDate: 1 } },
    );

/**
 * GET /api/me/teaching?termId= (G08): one card per class and subject the signed-in teacher
 * teaches in the active year, with the class and subject names, the number of active students,
 * how many assessments still have a missing grade and how many students are missing one.
 * With termId the two counts cover only that term's assessments: its termId, or no termId and a
 * date inside the term. The cards stay the same (the teaching assignment is for the whole year).
 * TeachingCardList in the contract: { items }, no paging.
 */
router.get(
  '/me/teaching',
  authorize('G08', 'read'),
  asyncHandler(async (req, res) => {
    const { termId } = querySchema.parse(req.query);
    const institutionId = req.user!.institutionId;

    const term = termId ? await findTerm(termId, institutionId) : null;
    if (termId && !term) throw new AppError(404, 'NOT_FOUND', 'המחצית לא נמצאה');

    const year = await AcademicYear.findOne({ institutionId, status: 'active' }).lean();
    if (!year) {
      res.json({ items: [] });
      return;
    }
    // "me": always the teacher's own assignments, whatever the access level
    const assignments = await TeachingAssignment.find({
      institutionId,
      yearId: year._id,
      teacherId: req.user!.id,
    })
      .sort({ classId: 1, subjectId: 1 })
      .lean();
    if (!assignments.length) {
      res.json({ items: [] });
      return;
    }

    const classIds = [...new Set(assignments.map((t) => String(t.classId)))].map(
      (id) => new Types.ObjectId(id),
    );
    const subjectIds = [...new Set(assignments.map((t) => String(t.subjectId)))];

    const inTerm = term
      ? [
          {
            $or: [
              { termId: term._id },
              {
                termId: null,
                date: { $gte: term.startDate, $lte: term.endDate },
              },
            ],
          },
        ]
      : [];

    // one query per collection, whatever the number of cards
    const [classes, subjects, students, assessments] = await Promise.all([
      SchoolClass.find({ _id: { $in: classIds } })
        .select('name')
        .lean(),
      Subject.find({ _id: { $in: subjectIds } })
        .select('name')
        .lean(),
      Student.aggregate<{ _id: Types.ObjectId; n: number }>([
        {
          $match: {
            institutionId: new Types.ObjectId(institutionId),
            classId: { $in: classIds },
            status: 'active',
            deletedAt: null,
          },
        },
        { $group: { _id: '$classId', n: { $sum: 1 } } },
      ]),
      Assessment.find({
        institutionId,
        $and: [
          { $or: assignments.map((t) => ({ classId: t.classId, subjectId: t.subjectId })) },
          ...inTerm,
        ],
      })
        .select('classId subjectId')
        .lean(),
    ]);
    // one query for all the missing grades (score null = not entered yet)
    const missing = await Grade.find({
      institutionId,
      assessmentId: { $in: assessments.map((a) => a._id) },
      score: null,
    })
      .select('assessmentId studentId')
      .lean();

    const className = new Map(classes.map((c) => [String(c._id), c.name]));
    const subjectName = new Map(subjects.map((s) => [String(s._id), s.name]));
    const studentCount = new Map(students.map((s) => [String(s._id), s.n]));

    const items = assignments.map((t) => {
      const ids = new Set(
        assessments
          .filter(
            (a) =>
              String(a.classId) === String(t.classId) &&
              String(a.subjectId) === String(t.subjectId),
          )
          .map((a) => String(a._id)),
      );
      const mine = missing.filter((g) => ids.has(String(g.assessmentId)));
      return {
        classId: String(t.classId),
        className: className.get(String(t.classId)) ?? '',
        subjectId: String(t.subjectId),
        subjectName: subjectName.get(String(t.subjectId)) ?? '',
        openAssessments: new Set(mine.map((g) => String(g.assessmentId))).size,
        studentsWithoutGrade: new Set(mine.map((g) => String(g.studentId))).size,
        studentCount: studentCount.get(String(t.classId)) ?? 0,
      };
    });
    res.json({ items });
  }),
);

export default router;
