import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../app';
import { connectDb, disconnectDb } from '../../db/connect';
import { signToken } from '../../middleware/auth';
import { SchoolClass, Student, User } from '../../models';
import { makeIsraeliId, seedCore } from '../../seed/core';
import { MAX_ROWS } from './check';
import { ImportJob } from './model';

// Runs only when MONGODB_URI_TEST is set, in its own database (the test files run in parallel).
const uri = process.env.MONGODB_URI_TEST?.replace(/\/([^/?]+)(\?|$)/, '/$1_s05$2');
const describeDb = uri ? describe : describe.skip;

const HEADER = 'שם פרטי,שם משפחה,תעודת זהות,כיתה,תאריך לידה';
const NEW_ID = makeIsraeliId(5001);
const KNOWN_ID = makeIsraeliId(1); // a student of ז1 in the core seed

describeDb('students import (with a database)', () => {
  jest.setTimeout(60_000);
  const app = createApp();
  let institutionId = '';
  let auth = {};

  const send = (action: 'validate' | 'commit', rows: string[], extra: object = {}) =>
    request(app)
      .post(`/api/students/import/${action}`)
      .set(auth)
      .send({ fileName: 'students.csv', csv: [HEADER, ...rows].join('\n'), ...extra });
  const tokenFor = (inst: string) => ({
    Authorization: `Bearer ${signToken({
      sub: '64b000000000000000000001',
      institutionId: inst,
      roles: ['secretary'],
    })}`,
  });

  beforeAll(async () => {
    await connectDb(uri);
  });
  beforeEach(async () => {
    await mongoose.connection.dropDatabase();
    await seedCore();
    await Student.syncIndexes();
    institutionId = String((await User.findOne())!.institutionId);
    auth = tokenFor(institutionId);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  const good = [`נועה,כהן,${NEW_ID},ז2,2013-04-12`, `שם חדש,לוי,${KNOWN_ID},ז2,`];

  it('validate reports new, updated and rejected rows, and changes no student', async () => {
    const before = await Student.countDocuments();
    const res = await send('validate', [
      ...good,
      `דן,לוי,${NEW_ID},ז1,`, // the same id twice
      ',לוי,123456789,ט9,2013-02-31',
    ]);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: expect.stringMatching(/^[a-f\d]{24}$/),
      fileName: 'students.csv',
      status: 'validated',
      totalRows: 4,
      toCreate: 1,
      toUpdate: 1,
      errors: [
        { row: 4, field: 'nationalId', message: 'תעודת הזהות מופיעה פעמיים בקובץ' },
        { row: 5, field: 'firstName', message: 'חסר שם פרטי' },
        { row: 5, field: 'nationalId', message: 'תעודת זהות לא תקינה' },
        { row: 5, field: 'className', message: 'כיתה לא קיימת' },
        { row: 5, field: 'birthDate', message: 'תאריך בפורמט YYYY-MM-DD' },
      ],
      committedAt: null,
      createdAt: expect.any(String),
    });
    expect(await Student.countDocuments()).toBe(before);
  });

  it('commit imports only the valid rows, and only once', async () => {
    const rows = [...good, 'בלי,תז,,ז1,'];
    const before = await Student.countDocuments();
    const known = await Student.findOne({ nationalId: KNOWN_ID }).lean();
    const jobId = (await send('validate', rows)).body.id;

    // two commits at the same time: one wins
    const both = await Promise.all([1, 2].map(() => send('commit', rows, { jobId })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const done = both.find((r) => r.status === 200)!.body;
    expect(done).toMatchObject({ id: jobId, status: 'committed', toCreate: 1, toUpdate: 1 });
    expect(done.errors).toHaveLength(1);
    expect(done.committedAt).toEqual(expect.any(String));
    expect((await send('commit', rows, { jobId })).body.error.code).toBe('CONFLICT');

    const z2 = await SchoolClass.findOne({ name: 'ז2' }).lean();
    expect(await Student.countDocuments()).toBe(before + 1);
    const created = await Student.findOne({ nationalId: NEW_ID }).lean();
    expect(created).toMatchObject({ firstName: 'נועה', status: 'active', tags: [], guardians: [] });
    expect(created?.birthDate?.toISOString()).toBe('2013-04-12T00:00:00.000Z');
    expect(String(created?.classId)).toBe(String(z2?._id));
    // an update keeps what is not in the file
    const updated = await Student.findOne({ nationalId: KNOWN_ID }).lean();
    expect(updated).toMatchObject({ firstName: 'שם חדש', guardians: known!.guardians });
  });

  it('opens the job again when the students are not saved', async () => {
    const jobId = (await send('validate', good)).body.id;
    const write = jest.spyOn(Student, 'bulkWrite').mockRejectedValueOnce(new Error('db down'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await send('commit', good, { jobId })).status).toBe(500);
    write.mockRestore();
    log.mockRestore();
    expect(await ImportJob.findById(jobId).lean()).toMatchObject({
      status: 'validated',
      committedAt: null,
    });
    expect((await send('commit', good, { jobId })).status).toBe(200);
  });

  it('returns 404 for a job that does not exist, or of another institution', async () => {
    const unknown = { jobId: '64b0000000000000000000aa' };
    expect((await send('commit', good, unknown)).status).toBe(404);
    const jobId = (await send('validate', good)).body.id;
    auth = tokenFor('64b0000000000000000000cc');
    expect((await send('commit', good, { jobId })).status).toBe(404);
  });

  it('rejects the row of a deleted student', async () => {
    await Student.updateOne({ nationalId: KNOWN_ID }, { $set: { deletedAt: new Date() } });
    const res = await send('validate', good);
    expect(res.body).toMatchObject({ toCreate: 1, toUpdate: 0 });
    expect(res.body.errors).toEqual([
      { row: 3, field: 'nationalId', message: 'התלמיד נמחק מהמערכת' },
    ]);
  });

  it('rejects a file without columns, without rows or with too many rows', async () => {
    const missing = await send('validate', [], { csv: 'שם פרטי,שם משפחה\nנועה,כהן' });
    expect(missing.status).toBe(400);
    expect(missing.body.error.details[0]).toMatchObject({ field: 'csv' });
    expect((await send('validate', [])).status).toBe(400);
    expect((await send('validate', Array(MAX_ROWS + 1).fill('א,ב,1,ז1,'))).status).toBe(400);
    expect(await ImportJob.countDocuments()).toBe(0);
  });
});
