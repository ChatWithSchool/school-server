import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../app';
import { connectDb, disconnectDb } from '../../db/connect';
import { AcademicYear, Institution, SchoolClass, Student } from '../../models';
import { DEMO_PASSWORD, seedCore } from '../../seed/core';
import { stfMail } from '../../seed/names';
import { Transcript } from './model';
import { seed } from './seed';

// Integration test: runs only when MONGODB_URI_TEST is set (a local MongoDB or the CI service).
const uri = process.env.MONGODB_URI_TEST?.replace(/\/([^/?]+)(\?|$)/, '/$1_g07$2');
const describeDb = uri ? describe : describe.skip;

describeDb('GET /api/reports/transcript/:studentId (with a database)', () => {
  jest.setTimeout(60_000);
  const app = createApp();
  let manager = '';
  let homeroomH1 = '';
  let termIds: string[] = [];

  const login = async (email: string) => {
    const res = await request(app).post('/api/auth/login').send({ email, password: DEMO_PASSWORD });
    expect(res.status).toBe(200);
    return res.body.token as string;
  };
  const studentsOf = async (className: string) => {
    const cls = await SchoolClass.findOne({ name: className });
    return Student.find({ classId: cls!._id }).sort({ nationalId: 1 });
  };
  const get = (token: string, studentId: unknown, term?: string) =>
    request(app)
      .get(`/api/reports/transcript/${String(studentId)}${term ? `?term=${term}` : ''}`)
      .set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    await connectDb(uri);
    await mongoose.connection.dropDatabase();
    await seedCore();
    // the terms collection belongs to another module: insert two terms directly
    const inst = await Institution.findOne({ name: 'בית ספר לדוגמה' });
    const year = await AcademicYear.findOne({ institutionId: inst!._id, status: 'active' });
    const inserted = await mongoose.connection.collection('terms').insertMany([
      {
        institutionId: inst!._id,
        yearId: year!._id,
        name: 'מחצית א',
        startDate: '2026-09-01',
        endDate: '2027-01-31',
        status: 'open',
      },
      {
        institutionId: inst!._id,
        yearId: year!._id,
        name: 'מחצית ב',
        startDate: '2027-02-01',
        endDate: '2027-06-30',
        status: 'open',
      },
    ]);
    termIds = Object.values(inserted.insertedIds).map(String);
    await seed();
    await seed(); // idempotent
    manager = await login(stfMail(0));
    homeroomH1 = await login(stfMail(2));
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  it('seeds idempotently', async () => {
    expect(await Transcript.countDocuments()).toBe(7);
  });

  it('returns the latest version for the term, in the contract shape', async () => {
    const [first] = await studentsOf('ח1');
    const res = await get(manager, first._id, termIds[0]);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(
      [
        'classId',
        'createdAt',
        'generatedBy',
        'homeroomNote',
        'id',
        'studentId',
        'subjects',
        'termId',
        'version',
      ].sort(),
    );
    expect(res.body).toMatchObject({
      studentId: String(first._id),
      termId: termIds[0],
      version: 2,
    });
    expect(res.body.subjects.length).toBeGreaterThan(0);
  });

  it('returns null for a missing final score and a missing note', async () => {
    const students = await studentsOf('ח1');
    const res = await get(manager, students[2]._id, termIds[0]);
    expect(res.status).toBe(200);
    expect(res.body.homeroomNote).toBeNull();
    expect(
      res.body.subjects.some((s: { finalScore: number | null }) => s.finalScore === null),
    ).toBe(true);
  });

  it('returns 404 with a reason when no report card was generated', async () => {
    const students = await studentsOf('ח1');
    const res = await get(manager, students[1]._id, termIds[1]);
    expect(res.status).toBe(404);
    expect(res.body.error?.message ?? res.body.message).toBeTruthy();
    expect((await get(manager, students[5]._id)).status).toBe(404);
    expect((await get(manager, '64b000000000000000000009')).status).toBe(404);
  });

  it('lets a homeroom teacher see only the students of their own class', async () => {
    const [h1] = await studentsOf('ח1');
    const [h2] = await studentsOf('ח2');
    expect((await get(homeroomH1, h1._id, termIds[0])).status).toBe(200);
    expect((await get(homeroomH1, h2._id, termIds[0])).status).toBe(403);
  });
});
