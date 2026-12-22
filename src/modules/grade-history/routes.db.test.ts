import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../app';
import { connectDb, disconnectDb } from '../../db/connect';
import { AcademicYear, Assessment, SchoolClass, Student, Subject, User } from '../../models';
import { DEMO_PASSWORD, seedCore } from '../../seed/core';
import { stfMail } from '../../seed/names';

// Integration test: runs only when MONGODB_URI_TEST is set (a local MongoDB or the CI service).
// Its own database (<name>_g03): the test files run in parallel, and another file's
// dropDatabase would delete this file's data in the middle of its tests.
const uri = process.env.MONGODB_URI_TEST?.replace(/\/([^/?]+)(\?|$)/, '/$1_g03$2');
const describeDb = uri ? describe : describe.skip;

describeDb('G03 grade history (with a database)', () => {
  jest.setTimeout(60_000);
  const app = createApp();
  // staff 0 is management, 2 is the homeroom teacher of ח1, 3 of ח2 (see STAFF in seed/core.ts)
  let management = '';
  let teacher = '';
  let otherTeacher = '';
  let historyUrl = '';
  let names = {};

  const login = async (email: string) => {
    const res = await request(app).post('/api/auth/login').send({ email, password: DEMO_PASSWORD });
    expect(res.status).toBe(200);
    return res.body.token as string;
  };

  beforeAll(async () => {
    await connectDb(uri);
    await mongoose.connection.dropDatabase();
    await seedCore();
    [management, teacher, otherTeacher] = await Promise.all(
      [stfMail(0), stfMail(2), stfMail(3)].map(login),
    );

    // an assessment of ח1, with one grade that is changed twice through G01: 70 -> 75 -> 90
    const cls = await SchoolClass.findOne({ name: 'ח1' }).lean();
    const user = await User.findOne({ email: stfMail(2) }).lean();
    const [year, subject, student] = await Promise.all([
      AcademicYear.findOne().lean(),
      Subject.findOne().lean(),
      Student.findOne({ classId: cls!._id }).lean(),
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
    const gradesUrl = `/api/assessments/${assessment._id}/grades`;
    const auth = { Authorization: `Bearer ${teacher}` };
    for (const score of [70, 75, 90]) {
      const res = await request(app)
        .put(`${gradesUrl}/bulk`)
        .set(auth)
        .send({ items: [{ studentId: String(student!._id), score }] });
      expect(res.status).toBe(204);
    }
    const list = await request(app).get(gradesUrl).set(auth);
    historyUrl = `/api/grades/${list.body.items[0].id}/history`;
    names = {
      changedByName: `${user!.firstName} ${user!.lastName}`,
      studentName: `${student!.firstName} ${student!.lastName}`,
      subjectName: subject!.name,
    };
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  it('shows the teacher of the class the changes, newest first', async () => {
    const auth = { Authorization: `Bearer ${teacher}` };
    const newest = await request(app).get(historyUrl).set(auth);
    expect(newest.status).toBe(200);
    expect(newest.body.items.map((i: { newScore: number }) => i.newScore)).toEqual([90, 75]);
    expect(newest.body.items[0]).toMatchObject({ oldScore: 75, newScore: 90, reason: null });
  });

  it('returns the names of who changed, the student and the subject, to every role', async () => {
    for (const token of [teacher, management]) {
      const res = await request(app).get(historyUrl).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.items).toHaveLength(2);
      for (const item of res.body.items) expect(item).toMatchObject(names);
    }
  });

  it('forbids a teacher of another class (403), and shows the history to management', async () => {
    const other = await request(app).get(historyUrl).set('Authorization', `Bearer ${otherTeacher}`);
    expect(other.status).toBe(403);
    expect(other.body.error.code).toBe('FORBIDDEN');

    const res = await request(app).get(historyUrl).set('Authorization', `Bearer ${management}`);
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(2);
  });
});
