import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../app';
import { connectDb, disconnectDb } from '../../db/connect';
import {
  AcademicYear,
  Assessment,
  GradeFeedback,
  GradeHistory,
  SchoolClass,
  Student,
  Subject,
  User,
} from '../../models';
import { DEMO_PASSWORD, seedCore } from '../../seed/core';
import { stfMail } from '../../seed/names';

// Integration test: runs only when MONGODB_URI_TEST is set (a local MongoDB or the CI service).
// Its own database (<name>_g01): the test files run in parallel, and another file's
// dropDatabase would delete this file's data in the middle of its tests.
const uri = process.env.MONGODB_URI_TEST?.replace(/\/([^/?]+)(\?|$)/, '/$1_g01$2');
const describeDb = uri ? describe : describe.skip;

describeDb('G01 grades writes (with a database)', () => {
  jest.setTimeout(60_000);
  const app = createApp();
  // staff 2 is the homeroom teacher of ח1, staff 3 of ח2 (see STAFF in seed/core.ts)
  let teacher = '';
  let otherTeacher = '';
  let gradesUrl = '';
  let studentIds: string[] = [];

  const login = async (email: string) => {
    const res = await request(app).post('/api/auth/login').send({ email, password: DEMO_PASSWORD });
    expect(res.status).toBe(200);
    return res.body.token as string;
  };

  beforeAll(async () => {
    await connectDb(uri);
    await mongoose.connection.dropDatabase();
    await seedCore();
    teacher = await login(stfMail(2));
    otherTeacher = await login(stfMail(3));

    // an assessment of ח1, taught by staff 2
    const cls = await SchoolClass.findOne({ name: 'ח1' }).lean();
    const user = await User.findOne({ email: stfMail(2) }).lean();
    const [year, subject] = await Promise.all([
      AcademicYear.findOne().lean(),
      Subject.findOne().lean(),
    ]);
    const assessment = await Assessment.create({
      institutionId: cls!.institutionId,
      yearId: year!._id,
      classId: cls!._id,
      subjectId: subject!._id,
      teacherId: user!._id,
      title: 'מבחן בדיקה',
      type: 'exam',
    });
    gradesUrl = `/api/assessments/${assessment._id}/grades`;
    const students = await Student.find({ classId: cls!._id }).limit(3).lean();
    studentIds = students.map((s) => String(s._id));
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  it('saves grades, keeps empty apart from 0, and writes changes of existing grades to history', async () => {
    const auth = { Authorization: `Bearer ${teacher}` };
    const [a, b, c] = studentIds;

    const first = await request(app)
      .put(`${gradesUrl}/bulk`)
      .set(auth)
      .send({
        items: [
          { studentId: a, score: 80 },
          { studentId: b, score: 0 },
          { studentId: c, score: null },
        ],
      });
    expect(first.status).toBe(204);

    const list = await request(app).get(gradesUrl).set(auth);
    const scoreOf = (id: string) =>
      list.body.items.find((g: { studentId: string }) => g.studentId === id)?.score;
    expect(scoreOf(a)).toBe(80);
    expect(scoreOf(b)).toBe(0); // 0 is a real grade
    expect(scoreOf(c)).toBeUndefined(); // an empty cell that was never entered is not stored
    expect(await GradeHistory.countDocuments()).toBe(0); // a first entry is not a change

    const second = await request(app)
      .put(`${gradesUrl}/bulk`)
      .set(auth)
      .send({
        items: [
          { studentId: a, score: 85 },
          { studentId: b, score: 0 },
        ],
      });
    expect(second.status).toBe(204);
    const history = await GradeHistory.find().lean();
    expect(history).toHaveLength(1); // b did not change
    expect(history[0]).toMatchObject({ previousGrade: 80, newGrade: 85 });
  });

  it('forbids a teacher of another class (403), and rejects a student of another class', async () => {
    const other = await request(app)
      .put(`${gradesUrl}/bulk`)
      .set('Authorization', `Bearer ${otherTeacher}`)
      .send({ items: [{ studentId: studentIds[0], score: 50 }] });
    expect(other.status).toBe(403);
    expect(other.body.error.code).toBe('FORBIDDEN');

    const otherClass = await SchoolClass.findOne({ name: 'ח2' }).lean();
    const stranger = await Student.findOne({ classId: otherClass!._id }).lean();
    const res = await request(app)
      .put(`${gradesUrl}/bulk`)
      .set('Authorization', `Bearer ${teacher}`)
      .send({ items: [{ studentId: String(stranger!._id), score: 50 }] });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('items.0.studentId');
  });

  it('adds feedback to a grade, only for the teacher of the class', async () => {
    const auth = { Authorization: `Bearer ${teacher}` };
    const list = await request(app).get(gradesUrl).set(auth);
    const gradeId = list.body.items[0].id;

    const res = await request(app)
      .post(`/api/grades/${gradeId}/feedback`)
      .set(auth)
      .send({ text: '  עבודה יפה  ' });
    expect(res.status).toBe(201);
    const saved = await GradeFeedback.findById(res.body.id).lean();
    expect(saved).toMatchObject({ text: 'עבודה יפה' });

    const other = await request(app)
      .post(`/api/grades/${gradeId}/feedback`)
      .set('Authorization', `Bearer ${otherTeacher}`)
      .send({ text: 'לא שלי' });
    expect(other.status).toBe(403);
  });
});
