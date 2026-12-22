import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../app';
import { connectDb, disconnectDb } from '../../db/connect';
import { Lesson, StaffProfile, User } from '../../models';
import { DEMO_PASSWORD, seedCore } from '../../seed/core';
import { seedShared } from '../../seed/shared';

// Integration test: runs only when MONGODB_URI_TEST is set (a local MongoDB or the CI service).
// Its own database (<name>_i05): the test files run in parallel.
const uri = process.env.MONGODB_URI_TEST?.replace(/\/([^/?]+)(\?|$)/, '/$1_i05$2');
const describeDb = uri ? describe : describe.skip;

describeDb('I05 PATCH /staff/:id (with a database)', () => {
  jest.setTimeout(60_000);
  const app = createApp();
  let manager: { id: string; token: string };
  let teacher: { id: string; token: string };

  const login = async (email: string) => {
    const res = await request(app).post('/api/auth/login').send({ email, password: DEMO_PASSWORD });
    expect(res.status).toBe(200);
    return res.body.token as string;
  };
  const patch = (token: string, id: string, body: object) =>
    request(app).patch(`/api/staff/${id}`).set('Authorization', `Bearer ${token}`).send(body);
  const get = (token: string, id: string) =>
    request(app).get(`/api/staff/${id}`).set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    await connectDb(uri);
    await mongoose.connection.dropDatabase();
    await seedCore();
    await seedShared();
    const m = await User.findOne({ roles: 'management', status: 'active' }).lean();
    const t = await User.findOne({ roles: ['teacher'], status: 'active' }).lean();
    manager = { id: String(m!._id), token: await login(m!.email) };
    teacher = { id: String(t!._id), token: await login(t!.email) };
    // the teacher has lessons in the seed: needed for the "disable" conflict below
    expect(await Lesson.exists({ teacherId: t!._id })).toBeTruthy();
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  it('a teacher changes her own name and phone (204), and GET shows them', async () => {
    const res = await patch(teacher.token, teacher.id, {
      firstName: 'מורית',
      lastName: 'בדיקה',
      phone: '050-1234567',
    });
    expect(res.status).toBe(204);

    const card = await get(teacher.token, teacher.id);
    expect(card.body).toMatchObject({
      firstName: 'מורית',
      lastName: 'בדיקה',
      phone: '050-1234567',
    });
  });

  it('a teacher cannot change her roles, start date or status, or a colleague (403)', async () => {
    for (const body of [
      { roles: ['management'] },
      { startDate: '2020-09-01' },
      { status: 'disabled' },
    ]) {
      const res = await patch(teacher.token, teacher.id, body);
      expect(res.status).toBe(403);
    }
    const res = await patch(teacher.token, manager.id, { phone: '050-7654321' });
    expect(res.status).toBe(403);

    const after = await User.findById(teacher.id).lean();
    expect(after!.roles).toEqual(['teacher']);
  });

  it('management changes the start date and roles (204); the date comes back as the same day', async () => {
    const res = await patch(manager.token, teacher.id, {
      startDate: '2021-09-01',
      roles: ['teacher', 'homeroom'],
    });
    expect(res.status).toBe(204);

    const card = await get(manager.token, teacher.id);
    expect(card.body.startDate).toBe('2021-09-01');
    expect([...card.body.roles].sort()).toEqual(['homeroom', 'teacher']);
  });

  it('a new list of roles keeps the roles outside StaffUpdate (a teacher who is also a parent)', async () => {
    await User.updateOne({ _id: teacher.id }, { $set: { roles: ['teacher', 'parent'] } });
    const res = await patch(manager.token, teacher.id, { roles: ['teacher', 'homeroom'] });
    expect(res.status).toBe(204);
    const after = await User.findById(teacher.id).lean();
    expect([...after!.roles].sort()).toEqual(['homeroom', 'parent', 'teacher']);
  });

  it('an invited staff member cannot be made active here (409): she joins through her invitation', async () => {
    const profile = await StaffProfile.findOne({ userId: { $ne: teacher.id } }).lean();
    const id = String(profile!.userId);
    await User.updateOne({ _id: id }, { $set: { status: 'invited' } });
    try {
      const res = await patch(manager.token, id, { status: 'active' });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('CONFLICT');
      expect((await User.findById(id).lean())!.status).toBe('invited');
    } finally {
      await User.updateOne({ _id: id }, { $set: { status: 'active' } });
    }
  });

  it('a staff member with lessons in the timetable cannot be disabled (409)', async () => {
    const res = await patch(manager.token, teacher.id, { status: 'disabled' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect((await User.findById(teacher.id).lean())!.status).toBe('active');
  });

  it('a staff member without lessons is disabled (204)', async () => {
    const withLessons = await Lesson.distinct('teacherId');
    const profiles = await StaffProfile.find().select('userId').lean();
    const free = await User.findOne({
      _id: { $in: profiles.map((p) => p.userId), $nin: withLessons },
      roles: { $ne: 'management' },
      status: 'active',
    }).lean();
    expect(free).toBeTruthy();

    const res = await patch(manager.token, String(free!._id), { status: 'disabled' });
    expect(res.status).toBe(204);
    expect((await User.findById(free!._id).lean())!.status).toBe('disabled');
  });

  it('a manager cannot disable herself or drop her own management role (409)', async () => {
    expect((await patch(manager.token, manager.id, { status: 'disabled' })).status).toBe(409);
    expect((await patch(manager.token, manager.id, { roles: ['teacher'] })).status).toBe(409);
    const me = await User.findById(manager.id).lean();
    expect(me!.status).toBe('active');
    expect(me!.roles).toContain('management');
  });

  it('404 for a user who is not a staff member, 400 for a bad body', async () => {
    const parent = await User.findOne({ roles: ['parent'] }).lean();
    expect((await patch(manager.token, String(parent!._id), { phone: '0501234567' })).status).toBe(
      404,
    );
    expect((await patch(manager.token, teacher.id, { startDate: '2021-02-30' })).status).toBe(400);
    expect((await patch(manager.token, teacher.id, {})).status).toBe(400);
  });
});
