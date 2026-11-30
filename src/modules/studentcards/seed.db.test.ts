import mongoose from 'mongoose';
import { connectDb, disconnectDb } from '../../db/connect';
import { SchoolClass, Student } from '../../models';
import { seedCore } from '../../seed/core';
import { StudentNote } from './model';
import { seed } from './seed';

// Runs only with MONGODB_URI_TEST. It DROPS its own database (the name gets the suffix _s06seed).
const uri = process.env.MONGODB_URI_TEST?.replace(/\/([^/?]+)(\?|$)/, '/$1_s06seed$2');
const describeDb = uri ? describe : describe.skip;

describeDb('student notes seed (with a database)', () => {
  jest.setTimeout(60_000);
  beforeAll(async () => {
    await connectDb(uri);
    await mongoose.connection.dropDatabase();
    await seedCore();
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  it('is idempotent: running it twice leaves the same number of notes', async () => {
    await seed();
    const first = await StudentNote.countDocuments();
    expect(first).toBeGreaterThan(0);
    await seed();
    expect(await StudentNote.countDocuments()).toBe(first);
  });

  it('has data for every state of the screen', async () => {
    const notes = await StudentNote.find().lean();
    expect(new Set(notes.map((n) => n.type))).toEqual(new Set(['positive', 'discipline', 'other']));
    expect(new Set(notes.map((n) => n.severity))).toEqual(new Set([null, 'low', 'medium', 'high']));
    expect(notes.some((n) => n.visibleToParent)).toBe(true);
    expect(notes.some((n) => !n.visibleToParent)).toBe(true);
    const deleted = notes.filter((n) => n.deletedAt);
    expect(deleted.length).toBeGreaterThan(0);
    expect(deleted.every((n) => !!n.deleteReason)).toBe(true);

    // a student with several notes, and a student with none
    const cls = await SchoolClass.findOne({ name: 'ח3' });
    const students = await Student.find({ classId: cls!._id }).sort({ nationalId: 1 });
    const active = (id: unknown) => StudentNote.countDocuments({ studentId: id, deletedAt: null });
    expect(await active(students[0]._id)).toBe(6);
    expect(await active(students[2]._id)).toBe(0);
  });
});
