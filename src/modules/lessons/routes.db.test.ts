import mongoose, { Types } from 'mongoose';
import request from 'supertest';
import { createApp } from '../../app';
import { connectDb, disconnectDb } from '../../db/connect';
import { Lesson, Room, SchoolClass, User } from '../../models';
import { DEMO_PASSWORD, seedCore } from '../../seed/core';
import { seedShared } from '../../seed/shared';

// Integration test: runs only when MONGODB_URI_TEST is set (a local MongoDB or the CI service).
// Its own database (<name>_t02): the test files run in parallel.
const uri = process.env.MONGODB_URI_TEST?.replace(/\/([^/?]+)(\?|$)/, '/$1_t02$2');
const describeDb = uri ? describe : describe.skip;

describeDb('T02 lessons, writing (with a database)', () => {
  jest.setTimeout(60_000);
  const app = createApp();
  let coordinator: string;

  const login = async (email: string) => {
    const res = await request(app).post('/api/auth/login').send({ email, password: DEMO_PASSWORD });
    expect(res.status).toBe(200);
    return res.body.token as string;
  };
  const as = (token: string) => ({
    validate: (body: object) =>
      request(app).post('/api/lessons/validate').set('Authorization', `Bearer ${token}`).send(body),
    create: (body: object) =>
      request(app).post('/api/lessons').set('Authorization', `Bearer ${token}`).send(body),
    update: (id: string, body: object) =>
      request(app).put(`/api/lessons/${id}`).set('Authorization', `Bearer ${token}`).send(body),
    remove: (id: string) =>
      request(app).delete(`/api/lessons/${id}`).set('Authorization', `Bearer ${token}`),
  });
  /** a lesson of the seed, as a LessonInput body */
  const bodyOf = (l: {
    classId: unknown;
    groupId?: unknown;
    subjectId: unknown;
    teacherId: unknown;
    roomId?: unknown;
    dayOfWeek: number;
    period: number;
  }) => ({
    classId: String(l.classId),
    groupId: l.groupId ? String(l.groupId) : null,
    subjectId: String(l.subjectId),
    teacherId: String(l.teacherId),
    roomId: l.roomId ? String(l.roomId) : null,
    dayOfWeek: l.dayOfWeek,
    period: l.period,
  });
  // Friday, the last periods: empty in the seed (checked in beforeAll)
  const FREE = { dayOfWeek: 5, period: 10 };
  const FREE2 = { dayOfWeek: 5, period: 9 };

  beforeAll(async () => {
    await connectDb(uri);
    await mongoose.connection.dropDatabase();
    await seedCore();
    await seedShared();
    const c = await User.findOne({ roles: 'coordinator' }).lean();
    coordinator = await login(c!.email);
    expect(await Lesson.countDocuments({ dayOfWeek: 5, period: { $in: [9, 10] } })).toBe(0);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  it('validate: a copy of an existing lesson clashes on teacher, class and room', async () => {
    const lesson = await Lesson.findOne({ roomId: { $ne: null } }).lean();
    const res = await as(coordinator).validate(bodyOf(lesson!));
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(false);
    expect(res.body.conflicts.map((c: { type: string }) => c.type).sort()).toEqual([
      'class',
      'room',
      'teacher',
    ]);
    for (const c of res.body.conflicts) {
      expect(c.lessonId).toBe(String(lesson!._id));
      expect(c.message).toEqual(expect.any(String));
    }
  });

  it('validate: an edited lesson does not clash with itself (lessonId)', async () => {
    const lesson = await Lesson.findOne().lean();
    const res = await as(coordinator).validate({
      ...bodyOf(lesson!),
      lessonId: String(lesson!._id),
    });
    expect(res.body).toEqual({ ok: true, conflicts: [] });
  });

  it('POST refuses a clash with 409 and saves nothing', async () => {
    const lesson = await Lesson.findOne().lean();
    const before = await Lesson.countDocuments();
    const res = await as(coordinator).create(bodyOf(lesson!));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    // Error.details in the contract is a list of { field, message }: the conflicts are not sent here
    expect(res.body.error.details).toBeUndefined();
    expect(await Lesson.countDocuments()).toBe(before);
  });

  it('an inactive room: validate reports room_inactive, POST answers 409', async () => {
    const lesson = await Lesson.findOne({ roomId: { $ne: null } }).lean();
    const room = await Room.findByIdAndUpdate(lesson!.roomId, { active: false });
    try {
      const body = { ...bodyOf(lesson!), ...FREE };
      const check = await as(coordinator).validate(body);
      expect(check.body.ok).toBe(false);
      expect(check.body.conflicts).toEqual([
        { type: 'room_inactive', lessonId: null, message: expect.any(String) },
      ]);
      expect((await as(coordinator).create(body)).status).toBe(409);
    } finally {
      await Room.updateOne({ _id: room!._id }, { active: true });
    }
  });

  it('create, move and delete a lesson in a free slot', async () => {
    const lesson = await Lesson.findOne().lean();
    const body = { ...bodyOf(lesson!), roomId: null, ...FREE };

    const created = await as(coordinator).create(body);
    expect(created.status).toBe(201);
    expect(Object.keys(created.body)).toEqual(['id']);
    const saved = await Lesson.findById(created.body.id).lean();
    expect(String(saved!.yearId)).toBe(String(lesson!.yearId));
    expect(saved!.groupId).toBeNull();

    const moved = await as(coordinator).update(created.body.id, { ...body, ...FREE2 });
    expect(moved.status).toBe(204);
    expect(await Lesson.findById(created.body.id).lean()).toMatchObject(FREE2);

    expect((await as(coordinator).remove(created.body.id)).status).toBe(204);
    expect(await Lesson.exists({ _id: created.body.id })).toBeNull();
    expect((await as(coordinator).remove(created.body.id)).status).toBe(404);
    expect((await as(coordinator).update(created.body.id, body)).status).toBe(404);
  });

  it('DELETE removes the substitutions (T03) of the lesson, and only them', async () => {
    const lesson = await Lesson.findOne().lean();
    const created = await as(coordinator).create({ ...bodyOf(lesson!), roomId: null, ...FREE });
    expect(created.status).toBe(201);

    const subs = mongoose.connection.collection('lesson_substitutions');
    const base = { institutionId: lesson!.institutionId, substituteTeacherId: lesson!.teacherId };
    const kept = await subs.countDocuments({ lessonId: lesson!._id });
    await subs.insertMany([
      { ...base, lessonId: new Types.ObjectId(created.body.id), date: '2026-12-25' },
      { ...base, lessonId: lesson!._id, date: '2099-01-01' },
    ]);

    expect((await as(coordinator).remove(created.body.id)).status).toBe(204);
    expect(await subs.countDocuments({ lessonId: new Types.ObjectId(created.body.id) })).toBe(0);
    expect(await subs.countDocuments({ lessonId: lesson!._id })).toBe(kept + 1);
    await subs.deleteOne({ lessonId: lesson!._id, date: '2099-01-01' });
  });

  it('a cross-class group: its lessons share a slot, and each one blocks its class', async () => {
    const lesson = await Lesson.findOne().lean();
    const [a, b] = await SchoolClass.find({ yearId: lesson!.yearId }).limit(2).lean();
    const groupId = String(new Types.ObjectId());
    const group = { ...bodyOf(lesson!), roomId: null, groupId, ...FREE };

    const first = await as(coordinator).create({ ...group, classId: String(a._id) });
    const second = await as(coordinator).create({ ...group, classId: String(b._id) });
    expect([first.status, second.status]).toEqual([201, 201]);

    // another lesson in class a, in the same slot, with another teacher: the class is taken
    const other = await User.findOne({
      roles: 'teacher',
      status: 'active',
      _id: { $ne: lesson!.teacherId },
    }).lean();
    const check = await as(coordinator).validate({
      ...group,
      groupId: null,
      classId: String(a._id),
      teacherId: String(other!._id),
    });
    expect(check.body.conflicts.map((c: { type: string }) => c.type)).toEqual(['class']);

    // a second lesson of the same group in class a: teacher and room are shared, the class is not
    const twice = await as(coordinator).validate({ ...group, classId: String(a._id) });
    expect(twice.body.conflicts.map((c: { type: string }) => c.type)).toEqual(['class']);

    await as(coordinator).remove(first.body.id);
    await as(coordinator).remove(second.body.id);
  });

  it('answers 404 for a class, subject, teacher or room outside the institution', async () => {
    const lesson = await Lesson.findOne().lean();
    const missing = String(new Types.ObjectId());
    for (const field of ['classId', 'subjectId', 'teacherId', 'roomId']) {
      const res = await as(coordinator).create({ ...bodyOf(lesson!), ...FREE, [field]: missing });
      expect(res.status).toBe(404);
    }
  });

  it('a teacher cannot write (403), even to a free slot', async () => {
    const t = await User.findOne({ roles: ['teacher'] }).lean();
    const teacher = await login(t!.email);
    const lesson = await Lesson.findOne().lean();
    const res = await as(teacher).create({ ...bodyOf(lesson!), ...FREE });
    expect(res.status).toBe(403);
  });
});
