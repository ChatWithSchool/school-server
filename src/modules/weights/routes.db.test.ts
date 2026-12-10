import mongoose, { Types } from 'mongoose';
import request from 'supertest';
import { createApp } from '../../app';
import { connectDb, disconnectDb } from '../../db/connect';
import { AcademicYear, Institution, Subject } from '../../models';
import { DEMO_PASSWORD, seedCore } from '../../seed/core';
import { stfMail } from '../../seed/names';
import { GradingWeight } from './model';
import { seed } from './seed';

// Integration test: runs only when MONGODB_URI_TEST is set (a local MongoDB or the CI service).
const uri = process.env.MONGODB_URI_TEST?.replace(/\/([^/?]+)(\?|$)/, '/$1_g06$2');
const describeDb = uri ? describe : describe.skip;

describeDb('GET /api/grading/weights (with a database)', () => {
  jest.setTimeout(60_000);
  const app = createApp();
  let manager = '';
  let coordinator = '';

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
    coordinator = await login(stfMail(9));
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  it('returns the seeded weights in the contract shape, for management and the coordinator', async () => {
    await seed();
    await seed(); // idempotent
    const count = await GradingWeight.countDocuments();

    for (const token of [manager, coordinator]) {
      const res = await request(app)
        .get('/api/grading/weights')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.items).toHaveLength(count);
      for (const item of res.body.items) {
        expect(Object.keys(item).sort()).toEqual([
          'gradeLevel',
          'id',
          'subjectId',
          'termId',
          'weights',
        ]);
        expect(item.weights.reduce((s: number, w: { percent: number }) => s + w.percent, 0)).toBe(
          100,
        );
      }
    }
    // without the terms collection only the year-level row is seeded, with termId null
    const yearRow = (
      await request(app).get('/api/grading/weights').set('Authorization', `Bearer ${manager}`)
    ).body.items.find((i: { termId: string | null }) => i.termId === null);
    expect(yearRow).toMatchObject({
      gradeLevel: 'ח',
      weights: [
        { type: 'exam', percent: 60 },
        { type: 'quiz', percent: 20 },
        { type: 'assignment', percent: 20 },
      ],
    });
  });

  it('returns only the active year of the user institution', async () => {
    const inst = await Institution.findOne({ name: 'בית ספר לדוגמה' });
    const subject = await Subject.findOne({ institutionId: inst!._id });
    const oldYear = await AcademicYear.create({
      institutionId: inst!._id,
      name: 'שנה קודמת',
      startDate: new Date(2000, 8, 1),
      endDate: new Date(2001, 5, 30),
      status: 'archived',
    });
    await GradingWeight.create({
      institutionId: inst!._id,
      yearId: oldYear._id,
      gradeLevel: 'ט',
      subjectId: subject!._id,
      weights: [{ type: 'exam', percent: 100 }],
    });
    const otherInst = new Types.ObjectId();
    await GradingWeight.create({
      institutionId: otherInst,
      yearId: new Types.ObjectId(),
      gradeLevel: 'ט',
      subjectId: new Types.ObjectId(),
      weights: [{ type: 'exam', percent: 100 }],
    });

    const activeYear = await AcademicYear.findOne({ institutionId: inst!._id, status: 'active' });
    const expected = await GradingWeight.countDocuments({
      institutionId: inst!._id,
      yearId: activeYear!._id,
    });
    const res = await request(app)
      .get('/api/grading/weights')
      .set('Authorization', `Bearer ${manager}`);
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(expected);
  });
});
