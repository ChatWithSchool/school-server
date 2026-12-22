import mongoose, { Types } from 'mongoose';
import request from 'supertest';
import { createApp } from '../../app';
import { connectDb, disconnectDb } from '../../db/connect';
import { signToken } from '../../middleware/auth';
import { AcademicYear, Institution, SchoolClass } from '../../models';
import { GradeLevel } from './model';

// Integration test: runs only when MONGODB_URI_TEST is set (a local MongoDB or the CI service).
const base = process.env.MONGODB_URI_TEST;
const describeDb = base ? describe : describe.skip;

/** Its own database, so it can drop it while other database tests run in parallel. */
function ownDatabase(uri: string): string {
  const url = new URL(uri);
  url.pathname = `${url.pathname.replace(/\/$/, '') || '/school_test'}_i01_structure`;
  return url.toString();
}

const institution = {
  name: 'תיכון הדוגמה',
  type: 'high',
  yearName: 'תשפ"ז',
  yearStartDate: '2026-09-01',
  yearEndDate: '2027-06-30',
};

describeDb('I01 server B (with a database)', () => {
  jest.setTimeout(60_000);
  const app = createApp();

  const post = (url: string, institutionId: string, body: object) =>
    request(app)
      .post(url)
      .set(
        'Authorization',
        `Bearer ${signToken({ sub: String(new Types.ObjectId()), institutionId, roles: ['management'] })}`,
      )
      .send(body);
  const postStructure = (id: string, ...gradeLevels: object[]) =>
    post(`/api/institutions/${id}/structure`, id, { gradeLevels });

  /** A new institution for each test, created through the endpoint itself. */
  async function newInstitution(): Promise<string> {
    const res = await post('/api/institutions', String(new Types.ObjectId()), institution);
    expect(res.status).toBe(201);
    return res.body.id as string;
  }
  const classesOf = async (institutionId: string) =>
    (await SchoolClass.find({ institutionId }).sort({ name: 1 }).lean()).map((c) => [
      c.grade,
      c.name,
    ]);

  beforeAll(async () => {
    await connectDb(ownDatabase(base!));
    await mongoose.connection.dropDatabase();
    await Promise.all([SchoolClass.syncIndexes(), GradeLevel.syncIndexes()]);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  it('creates an institution with its active year', async () => {
    const id = await newInstitution();

    const inst = await Institution.findById(id).lean();
    expect(inst).toMatchObject({ name: institution.name, type: 'high' });
    const years = await AcademicYear.find({ institutionId: id }).lean();
    expect(years).toHaveLength(1);
    expect(years[0]).toMatchObject({ name: 'תשפ"ז', status: 'active' });
    expect(years[0].startDate.toISOString().slice(0, 10)).toBe('2026-09-01');
    expect(String(inst!.activeYearId)).toBe(String(years[0]._id));
  });

  it('creates levels and classes, with automatic and with edited names', async () => {
    const id = await newInstitution();
    const res = await postStructure(
      id,
      { name: 'ז', order: 7, classCount: 2 },
      { name: 'ח', order: 8, classCount: 1, classNames: ['ח מדעים'] },
    );

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id });
    expect(await classesOf(id)).toEqual([
      ['ז', 'ז1'],
      ['ז', 'ז2'],
      ['ח', 'ח מדעים'],
    ]);
    const levels = await GradeLevel.find({ institutionId: id }).sort({ order: 1 }).lean();
    expect(levels.map((l) => [l.name, l.order, l.classCount])).toEqual([
      ['ז', 7, 2],
      ['ח', 8, 1],
    ]);
  });

  it('changes nothing when the same structure is sent again', async () => {
    const id = await newInstitution();
    const level = { name: 'ז', order: 7, classCount: 2 };
    await postStructure(id, level);
    const before = await SchoolClass.find({ institutionId: id }).sort({ name: 1 }).lean();

    expect((await postStructure(id, level)).status).toBe(201);

    const after = await SchoolClass.find({ institutionId: id }).sort({ name: 1 }).lean();
    expect(after.map((c) => String(c._id))).toEqual(before.map((c) => String(c._id)));
    expect(await GradeLevel.countDocuments({ institutionId: id })).toBe(1);
  });

  it('keeps the existing classes and their homeroom teacher when the wizard is used again', async () => {
    const id = await newInstitution();
    await postStructure(id, { name: 'ז', order: 7, classCount: 3 });
    const teacher = new Types.ObjectId();
    await SchoolClass.updateOne(
      { institutionId: id, name: 'ז1' },
      { $set: { homeroomTeacherId: teacher } },
    );

    await postStructure(id, { name: 'ז', order: 7, classCount: 1 });

    expect(await classesOf(id)).toHaveLength(3);
    const first = await SchoolClass.findOne({ institutionId: id, name: 'ז1' }).lean();
    expect(String(first!.homeroomTeacherId)).toBe(String(teacher));
    // the count is of the classes that really exist
    expect((await GradeLevel.findOne({ institutionId: id }).lean())!.classCount).toBe(3);
  });

  it('returns 409 and writes nothing when a class name belongs to another level', async () => {
    const id = await newInstitution();
    await postStructure(id, { name: 'ז', order: 7, classCount: 1 });

    const res = await postStructure(id, {
      name: 'ח',
      order: 8,
      classCount: 2,
      classNames: ['ח1', 'ז1'],
    });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(await classesOf(id)).toEqual([['ז', 'ז1']]);
  });

  it('keeps institutions apart', async () => {
    const [mine, other] = [await newInstitution(), await newInstitution()];
    const level = { name: 'ז', order: 7, classCount: 1 };
    await postStructure(other, level);

    // the same names in another institution are not a conflict
    expect((await postStructure(mine, level)).status).toBe(201);
    // and the id of another institution is "not found"
    const res = await post(`/api/institutions/${other}/structure`, mine, {
      gradeLevels: [{ name: 'ח', order: 8, classCount: 1 }],
    });
    expect(res.status).toBe(404);
    expect(await classesOf(other)).toEqual([['ז', 'ז1']]);
  });

  it('returns 404 when the institution has no active year', async () => {
    const inst = await Institution.create({ name: 'מוסד בלי שנה' });
    const res = await postStructure(String(inst._id), { name: 'ז', order: 7, classCount: 1 });
    expect(res.status).toBe(404);
  });
});
