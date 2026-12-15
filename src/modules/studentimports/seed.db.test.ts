import mongoose from 'mongoose';
import { connectDb, disconnectDb } from '../../db/connect';
import { seedCore } from '../../seed/core';
import { ImportJob } from './model';
import { seed } from './seed';

// Runs only when MONGODB_URI_TEST is set, in its own database (the test files run in parallel).
const uri = process.env.MONGODB_URI_TEST?.replace(/\/([^/?]+)(\?|$)/, '/$1_s05_seed$2');
const describeDb = uri ? describe : describe.skip;

describeDb('import jobs seed (with a database)', () => {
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

  it('has a job in every state, and changes nothing when run again', async () => {
    const before = await ImportJob.find().sort({ fileName: 1 }).lean();
    expect(new Set(before.map((j) => j.status))).toEqual(
      new Set(['validated', 'committed', 'cancelled']),
    );
    await seed();
    expect(await ImportJob.find().sort({ fileName: 1 }).lean()).toEqual(before);
  });
});
