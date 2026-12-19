import mongoose, { Types } from 'mongoose';
import request from 'supertest';
import { createApp } from '../../app';
import { connectDb, disconnectDb } from '../../db/connect';
import { AttendanceRecord, Grade, SchoolClass, Student } from '../../models';
import { DEMO_PASSWORD, seedCore } from '../../seed/core';
import { stfMail } from '../../seed/names';
import { addDays, toDateOnly } from '../../utils/dateOnly';
import { StudentNote } from './model';

// Integration test: runs only when MONGODB_URI_TEST is set (a local MongoDB or the CI service).
// It DROPS its own database (the name gets the suffix _s03sum), so other DB tests keep their data.
const uri = process.env.MONGODB_URI_TEST?.replace(/\/([^/?]+)(\?|$)/, '/$1_s03sum$2');
const describeDb = uri ? describe : describe.skip;

describeDb('GET /students/:id/summary (with a database)', () => {
  jest.setTimeout(60_000);
  const app = createApp();
  let manager = '';
  let homeroomH3 = ''; // homeroom teacher of class ח3 (staff #4)
  let studentH3 = '';
  let otherH3 = '';
  let studentH1 = '';

  const login = async (email: string) => {
    const res = await request(app).post('/api/auth/login').send({ email, password: DEMO_PASSWORD });
    expect(res.status).toBe(200);
    return res.body.token as string;
  };
  const studentOf = async (className: string, index: number) => {
    const cls = await SchoolClass.findOne({ name: className });
    const students = await Student.find({ classId: cls!._id }).sort({ nationalId: 1 });
    return students[index];
  };
  const summary = (token: string, studentId: string) =>
    request(app).get(`/api/students/${studentId}/summary`).set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    await connectDb(uri);
    await mongoose.connection.dropDatabase();
    await seedCore();
    manager = await login(stfMail(0));
    homeroomH3 = await login(stfMail(4));

    const s = await studentOf('ח3', 0);
    studentH3 = String(s._id);
    otherH3 = String((await studentOf('ח3', 1))._id);
    studentH1 = String((await studentOf('ח1', 0))._id);
    await Student.updateOne({ _id: s._id }, { tags: ['מעקב'] });

    const base = { institutionId: s.institutionId, classId: s.classId, studentId: s._id };
    const markedBy = new Types.ObjectId();
    const today = toDateOnly(new Date());
    const firstOfMonth = `${today.slice(0, 7)}-01`;
    // Only the daily record (period null) of this month counts: not the lesson records
    // (period 1 and 2) and not the day before the first of the month.
    await AttendanceRecord.insertMany([
      { ...base, date: firstOfMonth, period: null, status: 'present', markedBy },
      { ...base, date: firstOfMonth, period: 1, status: 'absent', markedBy },
      { ...base, date: firstOfMonth, period: 2, status: 'absent', markedBy },
      { ...base, date: addDays(firstOfMonth, -1), period: null, status: 'absent', markedBy },
    ]);

    const updatedBy = new Types.ObjectId();
    await Grade.insertMany([
      {
        institutionId: s.institutionId,
        assessmentId: new Types.ObjectId(),
        studentId: s._id,
        score: 90,
        updatedBy,
      },
      {
        institutionId: s.institutionId,
        assessmentId: new Types.ObjectId(),
        studentId: s._id,
        score: 75,
        updatedBy,
      },
      {
        institutionId: s.institutionId,
        assessmentId: new Types.ObjectId(),
        studentId: s._id,
        score: 80,
        updatedBy,
      },
      {
        institutionId: s.institutionId,
        assessmentId: new Types.ObjectId(),
        studentId: s._id,
        score: null,
        updatedBy,
      },
    ]);

    const note = {
      institutionId: s.institutionId,
      studentId: s._id,
      authorId: markedBy,
      text: 'x',
    };
    await StudentNote.insertMany([
      { ...note, type: 'positive' },
      { ...note, type: 'discipline', severity: 'low' },
      { ...note, type: 'other', deletedAt: new Date(), deleteReason: 'טעות' },
    ]);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  it('returns StudentSummary: the month attendance, the grade average, open notes and tags', async () => {
    const res = await summary(homeroomH3, studentH3);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      studentId: studentH3,
      attendanceMonthPercent: 100, // only the daily record of this month counts
      gradeAverage: 81.7, // (90 + 75 + 80) / 3; the score that was not entered is skipped
      openNotes: 2, // the deleted note is not counted
      tags: ['מעקב'],
    });
  });

  it('counts late as attended and absent as not attended', async () => {
    const s = await Student.findById(otherH3);
    const markedBy = new Types.ObjectId();
    const today = toDateOnly(new Date());
    const base = {
      institutionId: s!.institutionId,
      classId: s!.classId,
      studentId: s!._id,
      markedBy,
    };
    // three different days of this month (or today and earlier days when the month just began)
    const firstOfMonth = `${today.slice(0, 7)}-01`;
    const d2 = addDays(firstOfMonth, 1) <= today ? addDays(firstOfMonth, 1) : firstOfMonth;
    await AttendanceRecord.insertMany([
      { ...base, date: firstOfMonth, period: null, status: 'late' },
      ...(d2 !== firstOfMonth ? [{ ...base, date: d2, period: null, status: 'absent' }] : []),
    ]);
    const res = await summary(manager, otherH3);
    expect(res.body.attendanceMonthPercent).toBe(d2 !== firstOfMonth ? 50 : 100);
  });

  it('returns null and zero for a student without data', async () => {
    const res = await summary(manager, studentH1);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      attendanceMonthPercent: null,
      gradeAverage: null,
      openNotes: 0,
    });
  });

  it('a scoped teacher reaches only students of their own class; management gets 404 for a missing one', async () => {
    expect((await summary(homeroomH3, studentH1)).status).toBe(403);
    const missing = await summary(manager, '64b0000000000000000000ff');
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
  });
});
