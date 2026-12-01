import mongoose from 'mongoose';
import { connectDb, disconnectDb } from '../../db/connect';
import { SchoolClass } from '../../models';
import { seedCore } from '../../seed/core';
import { GradeLevel } from './model';
import { seed } from './seed';

// Integration test: runs only when MONGODB_URI_TEST is set (a local MongoDB or the CI service).
const base = process.env.MONGODB_URI_TEST;
const describeDb = base ? describe : describe.skip;

/** Its own database, so it can drop it while other database tests run in parallel. */
function ownDatabase(uri: string): string {
  const url = new URL(uri);
  url.pathname = `${url.pathname.replace(/\/$/, '') || '/school_test'}_grade_levels_seed`;
  return url.toString();
}

/** Every grade level as one sorted list of strings, to compare whole contents. */
async function levelsSnapshot(): Promise<string[]> {
  const levels = await GradeLevel.find().lean();
  return levels
    .map(
      (l) => `${String(l.institutionId)}|${String(l.yearId)}|${l.name}|${l.order}|${l.classCount}`,
    )
    .sort();
}

describeDb('grade levels seed (with a database)', () => {
  jest.setTimeout(60_000);

  beforeAll(async () => {
    await connectDb(ownDatabase(base!));
    await mongoose.connection.dropDatabase();
    await seedCore();
    await seed();
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  it('changes nothing when run again', async () => {
    const before = await levelsSnapshot();
    expect(before.length).toBeGreaterThan(0);

    await seed();

    expect(await levelsSnapshot()).toEqual(before);
  });

  it('matches the core classes: every level exists in classes.grade with classCount classes', async () => {
    const levels = await GradeLevel.find().lean();
    const classes = await SchoolClass.find().lean();

    for (const level of levels) {
      const ofLevel = classes.filter(
        (c) =>
          c.grade === level.name &&
          String(c.institutionId) === String(level.institutionId) &&
          String(c.yearId) === String(level.yearId),
      );
      expect({ name: level.name, classes: ofLevel.length }).toEqual({
        name: level.name,
        classes: level.classCount,
      });
    }
  });
});
