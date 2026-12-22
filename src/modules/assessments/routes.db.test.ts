import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../app';
import { connectDb, disconnectDb } from '../../db/connect';
import { AcademicYear, Assessment, Grade, SchoolClass, Student, Subject, User } from '../../models';
import { DEMO_PASSWORD, seedCore } from '../../seed/core';
import { stfMail } from '../../seed/names';
import { seedShared } from '../../seed/shared';

// Integration test: runs only when MONGODB_URI_TEST is set (a local MongoDB or the CI service).
// Its own database (<name>_g04): the test files run in parallel, and another file's
// dropDatabase would delete this file's users in the middle of its tests.
const uri = process.env.MONGODB_URI_TEST?.replace(/\/([^/?]+)(\?|$)/, '/$1_g04$2');
const describeDb = uri ? describe : describe.skip;

const FIELDS = [
  'classId',
  'date',
  'gradedCount',
  'groupId',
  'id',
  'subjectId',
  'teacherId',
  'termId',
  'title',
  'type',
  'weight',
];

describeDb('GET /api/assessments (with a database)', () => {
  jest.setTimeout(60_000);
  const app = createApp();

  const login = async (email: string) => {
    const res = await request(app).post('/api/auth/login').send({ email, password: DEMO_PASSWORD });
    expect(res.status).toBe(200);
    return res.body.token as string;
  };
  const get = (token: string, query = '') =>
    request(app).get(`/api/assessments${query}`).set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    await connectDb(uri);
    await mongoose.connection.dropDatabase();
    await seedCore();
    await seedShared();
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  it('gives management every assessment of the institution, as a page', async () => {
    const manager = await login(stfMail(0));
    const res = await get(manager);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(['items', 'page', 'size', 'total']);
    expect(res.body.total).toBe(await Assessment.countDocuments());
    expect(res.body).toMatchObject({ page: 1, size: 25 });
    expect(res.body.items).toHaveLength(25);
    expect(Object.keys(res.body.items[0]).sort()).toEqual(FIELDS);
  });

  it('pages through the list', async () => {
    const manager = await login(stfMail(0));
    const total = await Assessment.countDocuments();
    const last = await get(manager, `?page=2&size=${total - 2}`);
    expect(last.body.items).toHaveLength(2);
    expect(last.body).toMatchObject({ page: 2, total });
  });

  it('gives a teacher only her own assessments, with the graded count', async () => {
    const email = stfMail(8); // English in ז1, ז2 and ח1
    const teacher = await login(email);
    const me = await User.findOne({ email }).lean();
    const res = await get(teacher);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(await Assessment.countDocuments({ teacherId: me!._id }));
    for (const a of res.body.items as { id: string; teacherId: string; gradedCount: number }[]) {
      expect(a.teacherId).toBe(String(me!._id));
      expect(a.gradedCount).toBe(
        await Grade.countDocuments({ assessmentId: a.id, score: { $ne: null } }),
      );
    }
  });

  it('is forbidden to a role without G04', async () => {
    const secretary = await login(stfMail(1));
    const res = await get(secretary);
    expect(res.status).toBe(403);
  });

  describe('POST and PUT', () => {
    const email = stfMail(8); // English in ז1, ז2 and ח1
    let teacher = '';
    let manager = '';
    let me = '';
    let english = '';
    const classes: Record<string, string> = {};
    let created = '';

    const post = (token: string, body: object) =>
      request(app).post('/api/assessments').set('Authorization', `Bearer ${token}`).send(body);
    const put = (token: string, id: string, body: object) =>
      request(app).put(`/api/assessments/${id}`).set('Authorization', `Bearer ${token}`).send(body);
    const activeIn = (classId: string) => Student.countDocuments({ classId, status: 'active' });

    beforeAll(async () => {
      teacher = await login(email);
      manager = await login(stfMail(0));
      me = String((await User.findOne({ email }).lean())!._id);
      english = String((await Subject.findOne({ name: 'אנגלית' }).lean())!._id);
      for (const c of await SchoolClass.find().lean()) classes[c.name] = String(c._id);
    });

    const base = () => ({ title: 'בוחן פרק 4', type: 'quiz', subjectId: english, weight: 10 });

    it('lets a teacher create an assessment for her class, with an empty grade for each student', async () => {
      const res = await post(teacher, { ...base(), classId: classes['ז1'], date: '2026-12-01' });
      expect(res.status).toBe(201);
      expect(Object.keys(res.body)).toEqual(['id']);
      created = res.body.id;
      const saved = await Assessment.findById(created).lean();
      expect(saved).toMatchObject({
        title: 'בוחן פרק 4',
        type: 'quiz',
        weight: 10,
        date: '2026-12-01',
      });
      expect(String(saved!.teacherId)).toBe(me);
      expect(saved!.yearId).toBeTruthy();
      const grades = await Grade.find({ assessmentId: created }).lean();
      expect(grades).toHaveLength(await activeIn(classes['ז1']));
      expect(grades.every((g) => g.score === null)).toBe(true);
    });

    it('does not let a teacher create an assessment for a class that is not hers', async () => {
      const res = await post(teacher, { ...base(), classId: classes['ח2'] });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('answers 404 for a class that does not exist', async () => {
      const res = await post(teacher, {
        ...base(),
        classId: String(new mongoose.Types.ObjectId()),
      });
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it('lets management create an assessment, for the teacher of the class and subject', async () => {
      const res = await post(manager, { ...base(), classId: classes['ח1'] });
      expect(res.status).toBe(201);
      const saved = await Assessment.findById(res.body.id).lean();
      expect(String(saved!.teacherId)).toBe(me);
    });

    it('edits an assessment of the teacher and moves its empty grades with it', async () => {
      const res = await put(teacher, created, {
        ...base(),
        title: 'בוחן פרק 5',
        weight: 15,
        classId: classes['ז2'],
      });
      expect(res.status).toBe(204);
      expect(res.text).toBe('');
      const saved = await Assessment.findById(created).lean();
      expect(saved).toMatchObject({ title: 'בוחן פרק 5', weight: 15, date: null });
      expect(String(saved!.classId)).toBe(classes['ז2']);
      expect(await Grade.countDocuments({ assessmentId: created })).toBe(
        await activeIn(classes['ז2']),
      );
    });

    it('does not let a teacher edit an assessment of another teacher', async () => {
      const other = await Assessment.findOne({ teacherId: { $ne: me } }).lean();
      const res = await put(teacher, String(other!._id), {
        ...base(),
        classId: String(other!.classId),
      });
      expect(res.status).toBe(403);
    });

    it('answers 404 for an assessment that does not exist', async () => {
      const res = await put(teacher, String(new mongoose.Types.ObjectId()), {
        ...base(),
        classId: classes['ז2'],
      });
      expect(res.status).toBe(404);
    });

    it('keeps the weight, the term and the class once a grade was entered (409)', async () => {
      await Grade.updateOne({ assessmentId: created }, { score: 90 });
      const now = { ...base(), title: 'בוחן פרק 5', weight: 15, classId: classes['ז2'] };

      const weight = await put(teacher, created, { ...now, weight: 20 });
      expect(weight.status).toBe(409);
      expect(weight.body.error.code).toBe('CONFLICT');

      const moved = await put(teacher, created, { ...now, classId: classes['ז1'] });
      expect(moved.status).toBe(409);

      // the title may still change
      const title = await put(teacher, created, { ...now, title: 'בוחן פרק 5 (מתוקן)' });
      expect(title.status).toBe(204);
      expect((await Assessment.findById(created).lean())!.title).toBe('בוחן פרק 5 (מתוקן)');
      expect(await Grade.countDocuments({ assessmentId: created, score: 90 })).toBe(1);
    });

    it('saves the term that the date falls in', async () => {
      const year = await AcademicYear.findOne({ status: 'active' }).lean();
      const terms = mongoose.connection.collection('terms');
      const common = { institutionId: year!.institutionId, yearId: year!._id, status: 'open' };
      const { insertedId: first } = await terms.insertOne({
        ...common,
        name: 'מחצית א (בדיקה)',
        startDate: '2026-09-01',
        endDate: '2027-01-29',
      });
      const { insertedId: second } = await terms.insertOne({
        ...common,
        name: 'מחצית ב (בדיקה)',
        startDate: '2027-01-30',
        endDate: '2027-06-30',
      });

      const res = await post(teacher, { ...base(), classId: classes['ח1'], date: '2027-03-15' });
      expect(res.status).toBe(201);
      expect(String((await Assessment.findById(res.body.id).lean())!.termId)).toBe(String(second));

      // a date that moves it, with no grades yet, moves the term too
      const moved = await put(teacher, res.body.id, {
        ...base(),
        classId: classes['ח1'],
        date: '2026-11-10',
      });
      expect(moved.status).toBe(204);
      expect(String((await Assessment.findById(res.body.id).lean())!.termId)).toBe(String(first));

      // no date: no term
      const none = await post(teacher, { ...base(), classId: classes['ח1'] });
      expect((await Assessment.findById(none.body.id).lean())!.termId).toBeNull();

      await terms.deleteMany({ _id: { $in: [first, second] } });
    });

    it('accepts only a group of the active year', async () => {
      const year = await AcademicYear.findOne({ status: 'active' }).lean();
      const groups = mongoose.connection.collection('groups');
      const { insertedId: old } = await groups.insertOne({
        institutionId: year!.institutionId,
        yearId: new mongoose.Types.ObjectId(),
        name: 'קבוצה משנה קודמת',
        type: 'study',
      });

      const res = await post(teacher, { ...base(), classId: classes['ח1'], groupId: String(old) });
      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([{ field: 'groupId', message: 'הקבוצה לא נמצאה' }]);

      await groups.deleteOne({ _id: old });
    });
  });
});
