import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../app';
import { connectDb, disconnectDb } from '../../db/connect';
import { signToken } from '../../middleware/auth';
import { AcademicYear, SchoolClass, Student, User } from '../../models';
import { makeIsraeliId, seedCore } from '../../seed/core';
import { addDays, toDateOnly } from '../../utils/dateOnly';
import { ClassTransfer } from './model';

// Runs only when MONGODB_URI_TEST is set, in its own database (the test files run in parallel).
const uri = process.env.MONGODB_URI_TEST?.replace(/\/([^/?]+)(\?|$)/, '/$1_s07$2');
const describeDb = uri ? describe : describe.skip;

describeDb('POST /students/:id/transfer (with a database)', () => {
  jest.setTimeout(60_000);
  const app = createApp();
  let auth = {};
  let userId = '';
  let studentId = '';
  let firstDay = '';
  const classIds: Record<string, string> = {};

  const transfer = (body: object, id = studentId) =>
    request(app).post(`/api/students/${id}/transfer`).set(auth).send(body);
  const currentClass = async () => String((await Student.findById(studentId).lean())?.classId);

  beforeAll(async () => {
    await connectDb(uri);
    await mongoose.connection.dropDatabase();
    await seedCore();
    const secretary = await User.findOne({ roles: 'secretary' });
    userId = String(secretary!._id);
    const institutionId = String(secretary!.institutionId);
    auth = {
      Authorization: `Bearer ${signToken({ sub: userId, institutionId, roles: ['secretary'] })}`,
    };
    for (const c of await SchoolClass.find()) classIds[c.name] = String(c._id);
    firstDay = toDateOnly((await AcademicYear.findOne())!.startDate);
  });
  beforeEach(async () => {
    await ClassTransfer.deleteMany({});
    const student = await Student.findOneAndUpdate(
      { nationalId: makeIsraeliId(1) },
      { $set: { classId: classIds['ז1'] }, $unset: { deletedAt: 1 } },
      { new: true },
    );
    studentId = String(student!._id);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  it('moves the student and keeps the history', async () => {
    // the first day of the year itself is allowed
    const res = await transfer({ toClassId: classIds['ז2'], effectiveDate: firstDay });
    expect(res.status).toBe(204);
    expect(await currentClass()).toBe(classIds['ז2']);
    const history = await ClassTransfer.find().lean();
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ effectiveDate: firstDay, reason: null });
    expect(String(history[0].fromClassId)).toBe(classIds['ז1']);
    expect(String(history[0].toClassId)).toBe(classIds['ז2']);
    expect(String(history[0].transferredBy)).toBe(userId);
  });

  it('moves to another grade only with confirmGradeChange', async () => {
    const body = { toClassId: classIds['ח1'], effectiveDate: firstDay };
    const refused = await transfer(body);
    expect(refused.status).toBe(400);
    expect(refused.body.error.details[0].field).toBe('confirmGradeChange');
    expect(await currentClass()).toBe(classIds['ז1']);
    expect((await transfer({ ...body, confirmGradeChange: true })).status).toBe(204);
    expect(await currentClass()).toBe(classIds['ח1']);
  });

  it('rejects the same class, and a date before the year started', async () => {
    const same = await transfer({ toClassId: classIds['ז1'], effectiveDate: firstDay });
    expect(same.status).toBe(400);
    expect(same.body.error.details[0].field).toBe('toClassId');
    const early = await transfer({
      toClassId: classIds['ז2'],
      effectiveDate: addDays(firstDay, -1),
    });
    expect(early.status).toBe(400);
    expect(early.body.error.details[0].field).toBe('effectiveDate');
    expect(await ClassTransfer.countDocuments()).toBe(0);
  });

  it('accepts today, and rejects a date after today', async () => {
    const today = toDateOnly(new Date());
    const late = await transfer({ toClassId: classIds['ז2'], effectiveDate: addDays(today, 1) });
    expect(late.status).toBe(400);
    expect(late.body.error.code).toBe('VALIDATION_ERROR');
    expect(late.body.error.details[0].field).toBe('effectiveDate');
    expect(await currentClass()).toBe(classIds['ז1']);
    expect((await transfer({ toClassId: classIds['ז2'], effectiveDate: today })).status).toBe(204);
    expect(await currentClass()).toBe(classIds['ז2']);
  });

  it('returns 404 for a student or a class that is not in the institution', async () => {
    const unknown = '64b0000000000000000000aa';
    const body = { toClassId: classIds['ז2'], effectiveDate: firstDay };
    expect((await transfer(body, unknown)).status).toBe(404);
    expect((await transfer({ ...body, toClassId: unknown })).status).toBe(404);

    const other = await SchoolClass.create({
      institutionId: new mongoose.Types.ObjectId(),
      yearId: new mongoose.Types.ObjectId(),
      name: 'ז9',
      grade: 'ז',
    });
    expect((await transfer({ ...body, toClassId: String(other._id) })).status).toBe(404);

    await Student.updateOne({ _id: studentId }, { $set: { deletedAt: new Date() } });
    expect((await transfer(body)).status).toBe(404);
  });

  it('puts the student back when the history record is not saved', async () => {
    const create = jest.spyOn(ClassTransfer, 'create').mockRejectedValueOnce(new Error('db down'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const res = await transfer({ toClassId: classIds['ז2'], effectiveDate: firstDay });
    create.mockRestore();
    log.mockRestore();
    expect(res.status).toBe(500);
    expect(await currentClass()).toBe(classIds['ז1']);
  });
});
