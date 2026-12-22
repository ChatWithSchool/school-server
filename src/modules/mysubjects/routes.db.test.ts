import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../app';
import { connectDb, disconnectDb } from '../../db/connect';
import { Assessment, Grade, SchoolClass, Student, Subject, User } from '../../models';
import { DEMO_PASSWORD, seedCore } from '../../seed/core';
import { stfMail } from '../../seed/names';
import { seedShared } from '../../seed/shared';
import { addDays, toDateOnly } from '../../utils/dateOnly';

// Integration test: runs only when MONGODB_URI_TEST is set (a local MongoDB or the CI service).
// Its own database (<name>_g08): the test files run in parallel, and another file's
// dropDatabase would delete this file's users in the middle of its tests.
const uri = process.env.MONGODB_URI_TEST?.replace(/\/([^/?]+)(\?|$)/, '/$1_g08$2');
const describeDb = uri ? describe : describe.skip;

describeDb('GET /api/me/teaching (with a database)', () => {
  jest.setTimeout(60_000);
  const app = createApp();

  const login = async (email: string) => {
    const res = await request(app).post('/api/auth/login').send({ email, password: DEMO_PASSWORD });
    expect(res.status).toBe(200);
    return res.body.token as string;
  };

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

  it('returns one card per class and subject of the teacher, in the contract shape', async () => {
    const teacher = await login(stfMail(8)); // English in ז1, ז2 and ח1
    const res = await request(app)
      .get('/api/me/teaching')
      .set('Authorization', `Bearer ${teacher}`);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body)).toEqual(['items']);

    const classes = await SchoolClass.find().lean();
    const english = await Subject.findOne({ name: 'אנגלית' }).lean();
    const nameOf = (id: string) => classes.find((c) => String(c._id) === id)?.name;
    const cards: Record<string, Record<string, unknown>> = Object.fromEntries(
      (res.body.items as Record<string, unknown>[]).map((c) => [nameOf(c.classId as string), c]),
    );
    expect(Object.keys(cards).sort()).toEqual(['ז1', 'ז2', 'ח1']);
    for (const [name, card] of Object.entries(cards)) {
      expect(Object.keys(card).sort()).toEqual([
        'classId',
        'className',
        'openAssessments',
        'studentCount',
        'studentsWithoutGrade',
        'subjectId',
        'subjectName',
      ]);
      expect(card).toMatchObject({
        className: name,
        subjectId: String(english!._id),
        subjectName: 'אנגלית',
        studentCount: await Student.countDocuments({ classId: card.classId, status: 'active' }),
      });
      expect(card.studentCount).toBeGreaterThan(0);
    }
    // from the shared seed: some grades are not entered yet (score null)
    expect(cards['ז1']).toMatchObject({ openAssessments: 2, studentsWithoutGrade: 2 });
    expect(cards['ז2']).toMatchObject({ openAssessments: 0, studentsWithoutGrade: 0 });
    expect(cards['ח1']).toMatchObject({ openAssessments: 3, studentsWithoutGrade: 3 });
  });

  describe('with termId', () => {
    const today = toDateOnly(new Date());
    // the shared seed: per class and subject a quiz 35 days ago, an assignment 21, an exam 7
    const terms = {
      year: { name: 'כל השנה', startDate: addDays(today, -365), endDate: addDays(today, 365) },
      recent: { name: 'אחרונה', startDate: addDays(today, -14), endDate: today },
      future: { name: 'עתידית', startDate: addDays(today, 30), endDate: addDays(today, 60) },
    };
    const ids: Record<keyof typeof terms, string> = { year: '', recent: '', future: '' };

    let teacher = '';
    const get = (termId?: string) =>
      request(app)
        .get(`/api/me/teaching${termId ? `?termId=${termId}` : ''}`)
        .set('Authorization', `Bearer ${teacher}`);
    const byClass = (items: Record<string, unknown>[]) =>
      Object.fromEntries(items.map((c) => [c.className as string, c]));

    /** What the counts should be over the given assessments, read from the grades themselves. */
    async function expected(classId: string, assessmentFilter: Record<string, unknown>) {
      const english = await Subject.findOne({ name: 'אנגלית' }).lean();
      const list = await Assessment.find({
        classId,
        subjectId: english!._id,
        ...assessmentFilter,
      }).lean();
      const missing = await Grade.find({
        assessmentId: { $in: list.map((a) => a._id) },
        score: null,
      }).lean();
      return {
        openAssessments: new Set(missing.map((g) => String(g.assessmentId))).size,
        studentsWithoutGrade: new Set(missing.map((g) => String(g.studentId))).size,
      };
    }

    beforeAll(async () => {
      teacher = await login(stfMail(8));
      const me = await User.findOne({ email: stfMail(8) }).lean();
      for (const key of Object.keys(terms) as (keyof typeof terms)[]) {
        const { insertedId } = await mongoose.connection.collection('terms').insertOne({
          institutionId: me!.institutionId,
          status: 'open',
          ...terms[key],
        });
        ids[key] = String(insertedId);
      }
    });

    it('keeps the cards and the counts of the whole year for a term covering it', async () => {
      const all = await get();
      const year = await get(ids.year);
      expect(year.status).toBe(200);
      expect(year.body).toEqual(all.body);
    });

    it('counts only the assessments dated inside the term', async () => {
      const res = await get(ids.recent);
      expect(res.status).toBe(200);
      const cards = byClass(res.body.items);
      expect(Object.keys(cards).sort()).toEqual(['ז1', 'ז2', 'ח1']);
      for (const card of Object.values(cards))
        expect(card).toMatchObject(
          await expected(card.classId as string, {
            date: { $gte: terms.recent.startDate, $lte: terms.recent.endDate },
          }),
        );
      // the open quiz and assignment of ח1 are older than the term
      expect(cards['ח1'].openAssessments).toBeLessThan(3);
    });

    it('gives the same cards with zero counts for a term with no assessments', async () => {
      const res = await get(ids.future);
      expect(res.status).toBe(200);
      const cards = byClass(res.body.items);
      expect(Object.keys(cards).sort()).toEqual(['ז1', 'ז2', 'ח1']);
      for (const card of Object.values(cards))
        expect(card).toMatchObject({ openAssessments: 0, studentsWithoutGrade: 0 });
    });

    it('goes by the termId of an assessment before its date', async () => {
      // an open assessment of ח1 dated in "recent" but belonging to "future"
      const h1 = await SchoolClass.findOne({ name: 'ח1' }).lean();
      const english = await Subject.findOne({ name: 'אנגלית' }).lean();
      const open = await Grade.findOne({
        score: null,
        assessmentId: {
          $in: (await Assessment.find({ classId: h1!._id, subjectId: english!._id }).lean()).map(
            (a) => a._id,
          ),
        },
      }).lean();
      const moved = await Assessment.findById(open!.assessmentId).lean();
      await Assessment.updateOne(
        { _id: moved!._id },
        { termId: ids.future, date: addDays(today, -3) },
      );
      try {
        const future = byClass((await get(ids.future)).body.items);
        expect(future['ח1']).toMatchObject(await expected(String(h1!._id), { _id: moved!._id }));
        expect(future['ח1'].openAssessments).toBe(1);
        const recent = byClass((await get(ids.recent)).body.items);
        expect(recent['ח1']).toMatchObject(
          await expected(String(h1!._id), {
            termId: null,
            date: { $gte: terms.recent.startDate, $lte: terms.recent.endDate },
          }),
        );
      } finally {
        await Assessment.updateOne(
          { _id: moved!._id },
          { $set: { date: moved!.date }, $unset: { termId: 1 } },
        );
      }
    });

    it('answers 404 for a term that is not in the institution', async () => {
      const res = await get(String(new mongoose.Types.ObjectId()));
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });
  });

  it('is forbidden to management (no G08 in the permission matrix)', async () => {
    const manager = await login(stfMail(0));
    const res = await request(app)
      .get('/api/me/teaching')
      .set('Authorization', `Bearer ${manager}`);
    expect(res.status).toBe(403);
  });
});
