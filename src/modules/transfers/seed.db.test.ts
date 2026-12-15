import mongoose from 'mongoose';
import { connectDb, disconnectDb } from '../../db/connect';
import { Student } from '../../models';
import { seedCore } from '../../seed/core';
import { ClassTransfer } from './model';
import { seed } from './seed';

// Runs only when MONGODB_URI_TEST is set, in its own database (the test files run in parallel).
const uri = process.env.MONGODB_URI_TEST?.replace(/\/([^/?]+)(\?|$)/, '/$1_s07_seed$2');
const describeDb = uri ? describe : describe.skip;

describeDb('class transfers seed (with a database)', () => {
  jest.setTimeout(60_000);

  beforeAll(async () => {
    await connectDb(uri);
    await mongoose.connection.dropDatabase();
    await seedCore();
    await seed();
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  it('creates no duplicates when run again', async () => {
    const before = await ClassTransfer.countDocuments();
    expect(before).toBe(4);
    await seed();
    expect(await ClassTransfer.countDocuments()).toBe(before);
  });

  it("ends every student's history in the student's current class", async () => {
    const transfers = await ClassTransfer.find().sort({ effectiveDate: 1 }).lean();
    const last = new Map(transfers.map((t) => [String(t.studentId), String(t.toClassId)]));
    for (const [studentId, toClassId] of last) {
      const student = await Student.findById(studentId).lean();
      expect(String(student?.classId)).toBe(toClassId);
    }
  });
});
