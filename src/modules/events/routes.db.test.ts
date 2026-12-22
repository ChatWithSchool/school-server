import mongoose, { Types } from 'mongoose';
import request from 'supertest';
import { createApp } from '../../app';
import { connectDb, disconnectDb } from '../../db/connect';
import { signToken } from '../../middleware/auth';
import { AcademicYear, Institution, SchoolEvent } from '../../models';

// Integration test: runs only when MONGODB_URI_TEST is set (a local MongoDB or the CI service).
const base = process.env.MONGODB_URI_TEST;
const describeDb = base ? describe : describe.skip;

/** Its own database, so it can drop it while other database tests run in parallel. */
function ownDatabase(uri: string): string {
  const url = new URL(uri);
  url.pathname = `${url.pathname.replace(/\/$/, '') || '/school_test'}_i07_events`;
  return url.toString();
}

const event = {
  title: 'טיול שנתי',
  type: 'event',
  startDate: '2027-03-01',
  endDate: '2027-03-02',
  gradeLevels: ['ח'],
};

describeDb('I07 server B (with a database)', () => {
  jest.setTimeout(60_000);
  const app = createApp();
  let mine: string;
  let other: string;
  let yearId: string;

  const send = (
    method: 'get' | 'post' | 'put' | 'delete',
    url: string,
    institutionId: string,
    body?: object,
  ) =>
    request(app)
      [method](url)
      .set(
        'Authorization',
        `Bearer ${signToken({ sub: String(new Types.ObjectId()), institutionId, roles: ['management'] })}`,
      )
      .send(body);

  async function newInstitution(name: string): Promise<[string, string]> {
    const inst = await Institution.create({ name });
    const year = await AcademicYear.create({
      institutionId: inst._id,
      name: 'תשפ"ז',
      startDate: new Date('2026-09-01'),
      endDate: new Date('2027-06-30'),
    });
    await Institution.updateOne({ _id: inst._id }, { $set: { activeYearId: year._id } });
    return [String(inst._id), String(year._id)];
  }
  const create = async () => (await send('post', '/api/events', mine, event)).body.id as string;

  beforeAll(async () => {
    await connectDb(ownDatabase(base!));
    await mongoose.connection.dropDatabase();
    [mine, yearId] = await newInstitution('המוסד שלי');
    [other] = await newInstitution('מוסד אחר');
  });
  afterEach(() => SchoolEvent.deleteMany({}));
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  it('creates an event of the active year, for its grade levels only', async () => {
    const res = await send('post', '/api/events', mine, event);

    expect(res.status).toBe(201);
    const saved = await SchoolEvent.findById(res.body.id).lean();
    expect(saved).toMatchObject(event);
    expect(String(saved!.institutionId)).toBe(mine);
    expect(String(saved!.yearId)).toBe(yearId);
    const list = await send('get', '/api/events', mine);
    expect(list.body.items).toEqual([{ id: res.body.id, ...event }]);
  });

  it('replaces the event with PUT: without gradeLevels it is for the whole institution', async () => {
    const id = await create();
    const body = {
      title: 'חופשה',
      type: 'vacation',
      startDate: '2027-04-01',
      endDate: '2027-04-05',
    };

    expect((await send('put', `/api/events/${id}`, mine, body)).status).toBe(204);

    const saved = await SchoolEvent.findById(id).lean();
    expect(saved).toMatchObject({ ...body, gradeLevels: [] });
    expect(String(saved!.yearId)).toBe(yearId);
  });

  it('deletes only the chosen event, and the second time returns 404', async () => {
    const [id, kept] = [await create(), await create()];

    expect((await send('delete', `/api/events/${id}`, mine)).status).toBe(204);

    expect((await SchoolEvent.find().lean()).map((e) => String(e._id))).toEqual([kept]);
    expect((await send('delete', `/api/events/${id}`, mine)).status).toBe(404);
  });

  it('does not show, change or delete an event of another institution', async () => {
    const id = await create();

    expect((await send('get', '/api/events', other)).body.items).toEqual([]);
    const put = await send('put', `/api/events/${id}`, other, { ...event, title: 'שינוי' });
    expect(put.status).toBe(404);
    expect((await send('delete', `/api/events/${id}`, other)).status).toBe(404);
    expect(await SchoolEvent.findById(id).lean()).toMatchObject(event);
  });

  it('returns 404 when the institution has no active year', async () => {
    const inst = await Institution.create({ name: 'מוסד בלי שנה' });
    const res = await send('post', '/api/events', String(inst._id), event);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
