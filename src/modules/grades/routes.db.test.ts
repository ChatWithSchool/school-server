import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../app';
import { connectDb, disconnectDb } from '../../db/connect';
import { DEMO_PASSWORD, seedCore } from '../../seed/core';
import { stfMail } from '../../seed/names';
import {
  AcademicYear,
  Assessment,
  Grade,
  GradeFeedback,
  Institution,
  Student,
  Subject,
  User,
} from '../../models';
import { getScopedClassIds } from '../../services/scope';

// Integration test: runs only when MONGODB_URI_TEST is set (a local MongoDB or the CI service).
// Its own database (<name>_g02): the test files run in parallel, and another file's
// dropDatabase would delete this file's users in the middle of its tests.
const uri = process.env.MONGODB_URI_TEST?.replace(/\/([^/?]+)(\?|$)/, '/$1_g02$2');
const describeDb = uri ? describe : describe.skip;

describeDb('GET /api/students/:id/grades scoped access (with a database)', () => {
  jest.setTimeout(60_000);
  const app = createApp();
  let teacher = '';
  let teacherUserId = '';
  let inScopeStudentId = '';
  let outOfScopeStudentId = '';

  const login = async (email: string) => {
    const res = await request(app).post('/api/auth/login').send({ email, password: DEMO_PASSWORD });
    expect(res.status).toBe(200);
    return res.body.token as string;
  };

  const getGrades = (studentId: string) =>
    request(app).get(`/api/students/${studentId}/grades`).set('Authorization', `Bearer ${teacher}`);

  beforeAll(async () => {
    await connectDb(uri);
    await mongoose.connection.dropDatabase();
    await seedCore();
    teacher = await login(stfMail(8));

    const user = await User.findOne({ email: stfMail(8) }).lean();
    teacherUserId = String(user!._id);

    const scoped = (await getScopedClassIds(teacherUserId)).map(String);
    const students = await Student.find({ deletedAt: null }).lean();
    inScopeStudentId = String(
      students.find((s) => s.classId && scoped.includes(String(s.classId)))!._id,
    );
    outOfScopeStudentId = String(
      students.find((s) => s.classId && !scoped.includes(String(s.classId)))!._id,
    );
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  it('lets a teacher read grades of a student in their class', async () => {
    const res = await getGrades(inScopeStudentId);
    expect(res.status).toBe(200);
    expect(res.body.studentId).toBe(inScopeStudentId);
  });

  it('forbids a teacher from reading a student outside their classes', async () => {
    const res = await getGrades(outOfScopeStudentId);
    expect(res.status).toBe(403);
  });

  it('returns studentName, subjectName and authorName', async () => {
    const student = await Student.findById(inScopeStudentId).lean();
    const teacherUser = await User.findById(teacherUserId).lean();
    const [year, subject] = await Promise.all([
      AcademicYear.findOne().lean(),
      Subject.findOne({ code: 'ENG' }).lean(),
    ]);
    const assessment = await Assessment.create({
      institutionId: student!.institutionId,
      yearId: year!._id,
      classId: student!.classId,
      subjectId: subject!._id,
      teacherId: teacherUserId,
      title: 'מבחן בדיקה',
      type: 'exam',
      date: '2026-01-10',
    });
    const grade = await Grade.create({
      institutionId: student!.institutionId,
      assessmentId: assessment._id,
      studentId: inScopeStudentId,
      score: 90,
      updatedBy: teacherUserId,
    });
    await GradeFeedback.create({
      institutionId: student!.institutionId,
      gradeId: grade._id,
      studentId: inScopeStudentId,
      text: 'טקסט בדיקה',
      authorId: teacherUserId,
    });

    const res = await getGrades(inScopeStudentId);
    expect(res.status).toBe(200);
    expect(res.body.studentName).toBe(`${student!.firstName} ${student!.lastName}`);
    const eng = res.body.subjects.find(
      (s: { subjectId: string }) => s.subjectId === String(subject!._id),
    );
    expect(eng.subjectName).toBe(subject!.name);
    expect(eng.feedback).toHaveLength(1);
    expect(eng.feedback[0].authorId).toBe(teacherUserId);
    expect(eng.feedback[0].authorName).toBe(`${teacherUser!.firstName} ${teacherUser!.lastName}`);
  });

  it('does not expose a student of another institution, even to management', async () => {
    const otherInst = await Institution.create({ name: 'מוסד אחר' });
    const otherStudent = await Student.create({
      institutionId: otherInst._id,
      firstName: 'שם',
      lastName: 'אחר',
      nationalId: '000000018',
    });
    const management = await login(stfMail(0));
    const res = await request(app)
      .get(`/api/students/${otherStudent._id}/grades`)
      .set('Authorization', `Bearer ${management}`);
    expect(res.status).toBe(404);
    expect(res.body.studentName).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain('אחר');
  });

  it('forbids a role without access to G02 (secretary)', async () => {
    const secretary = await login(stfMail(1));
    const res = await request(app)
      .get(`/api/students/${inScopeStudentId}/grades`)
      .set('Authorization', `Bearer ${secretary}`);
    expect(res.status).toBe(403);
  });

  it('lets a guardian read grades of a student outside the teacher scope', async () => {
    const scoped = (await getScopedClassIds(teacherUserId)).map(String);
    const other = await Student.findOne({
      _id: { $ne: outOfScopeStudentId },
      deletedAt: null,
      classId: { $nin: scoped, $ne: null },
    }).lean();
    expect((await getGrades(String(other!._id))).status).toBe(403);
    await Student.updateOne(
      { _id: other!._id },
      { $push: { guardians: { name: 'הורה בדיקה', userId: teacherUserId } } },
    );
    const res = await getGrades(String(other!._id));
    expect(res.status).toBe(200);
    expect(res.body.studentName).toBe(`${other!.firstName} ${other!.lastName}`);
  });

  it('lets a user read their own grades through Student.userId', async () => {
    // The student is outside the teacher's classes, so only isSelf can allow this.
    await Student.updateOne({ _id: outOfScopeStudentId }, { userId: teacherUserId });
    const res = await getGrades(outOfScopeStudentId);
    expect(res.status).toBe(200);
  });
});
