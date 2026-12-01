import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../app';
import { connectDb, disconnectDb } from '../../db/connect';
import { AcademicYear, Institution, Lesson, SchoolClass, Subject, User } from '../../models';
import { DEMO_PASSWORD, INSTITUTION_NAME, seedCore } from '../../seed/core';
import { stfMail } from '../../seed/names';

// Integration test: runs only when MONGODB_URI_TEST is set (a local MongoDB or the CI service).
const uri = process.env.MONGODB_URI_TEST;
const describeDb = uri ? describe : describe.skip;

describeDb('schedule API (with a database)', () => {
  jest.setTimeout(60_000);
  const app = createApp();
  let manager = '';

  const login = async (email: string) => {
    const res = await request(app).post('/api/auth/login').send({ email, password: DEMO_PASSWORD });
    expect(res.status).toBe(200);
    return res.body.token as string;
  };

  beforeAll(async () => {
    await connectDb(uri);
    await mongoose.connection.dropDatabase();
    await seedCore();
    manager = await login(stfMail(0));

    const institution = await Institution.findOne({ name: INSTITUTION_NAME }).lean();
    if (!institution) throw new Error('The core seed did not create an institution');
    const year = await AcademicYear.findOne({
      institutionId: institution._id,
      status: 'active',
    }).lean();
    const [homeroomClass, anotherClass, math, english, mathTeacher, englishTeacher] =
      await Promise.all([
        SchoolClass.findOne({ institutionId: institution._id, name: 'ח1' }).lean(),
        SchoolClass.findOne({ institutionId: institution._id, name: 'ז1' }).lean(),
        Subject.findOne({ institutionId: institution._id, code: 'MATH' }).lean(),
        Subject.findOne({ institutionId: institution._id, code: 'ENG' }).lean(),
        User.findOne({ institutionId: institution._id, email: stfMail(2) }).lean(),
        User.findOne({ institutionId: institution._id, email: stfMail(8) }).lean(),
      ]);
    if (
      !year ||
      !homeroomClass ||
      !anotherClass ||
      !math ||
      !english ||
      !mathTeacher ||
      !englishTeacher
    ) {
      throw new Error('The core seed is missing schedule test data');
    }

    await Lesson.insertMany([
      {
        institutionId: institution._id,
        yearId: year._id,
        classId: homeroomClass._id,
        subjectId: math._id,
        teacherId: mathTeacher._id,
        dayOfWeek: 0,
        period: 1,
      },
      {
        institutionId: institution._id,
        yearId: year._id,
        classId: anotherClass._id,
        subjectId: english._id,
        teacherId: englishTeacher._id,
        dayOfWeek: 1,
        period: 2,
      },
    ]);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  it('returns the schedule template as CSV for management', async () => {
    const response = await request(app)
      .get('/api/schedule/template')
      .set('Authorization', `Bearer ${manager}`);
    const lines = response.text
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .filter(Boolean);

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/^text\/csv(?:;|$)/i);
    expect(lines[0]).toBe('יום,שעה,כיתה,מקצוע,מורה,חדר');
    expect(lines.length).toBeGreaterThan(1);
  });
});
