import mongoose, { Types } from 'mongoose';
import request from 'supertest';
import { createApp } from '../../app';
import { connectDb, disconnectDb } from '../../db/connect';
import { signToken } from '../../middleware/auth';
import { SchoolClass, Student } from '../../models';
import { DEMO_PASSWORD, seedCore } from '../../seed/core';
import { stfMail } from '../../seed/names';
import { seed } from './seed';

// Integration test: runs only when MONGODB_URI_TEST is set (a local MongoDB or the CI service).
// It DROPS its own database (the name gets the suffix _s06), so other DB tests keep their data.
const uri = process.env.MONGODB_URI_TEST?.replace(/\/([^/?]+)(\?|$)/, '/$1_s06$2');
const describeDb = uri ? describe : describe.skip;

describeDb('student card and notes API (with a database)', () => {
  jest.setTimeout(60_000);
  const app = createApp();
  let manager = '';
  let secretary = '';
  let homeroomH3 = ''; // homeroom teacher of class ח3 (staff #4)
  let busyH3 = ''; // six visible notes and one soft-deleted (from the seed)
  let emptyH3 = ''; // no notes
  let studentH1 = '';
  let institutionId = '';

  const login = async (email: string) => {
    const res = await request(app).post('/api/auth/login').send({ email, password: DEMO_PASSWORD });
    expect(res.status).toBe(200);
    return res.body.token as string;
  };
  const studentOf = async (className: string, index: number) => {
    const cls = await SchoolClass.findOne({ name: className });
    const students = await Student.find({ classId: cls!._id }).sort({ nationalId: 1 });
    return students[index];
  };

  beforeAll(async () => {
    await connectDb(uri);
    await mongoose.connection.dropDatabase();
    await seedCore();
    await seed();
    manager = await login(stfMail(0));
    secretary = await login(stfMail(1));
    homeroomH3 = await login(stfMail(4));
    const busy = await studentOf('ח3', 0);
    busyH3 = String(busy._id);
    institutionId = String(busy.institutionId);
    emptyH3 = String((await studentOf('ח3', 2))._id);
    studentH1 = String((await studentOf('ח1', 0))._id);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  const get = (token: string, url: string) =>
    request(app).get(`/api${url}`).set('Authorization', `Bearer ${token}`);
  const post = (token: string, studentId: string, body: object) =>
    request(app)
      .post(`/api/students/${studentId}/notes`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);

  describe('S06 notes', () => {
    it('returns { items } in the contract shape, newest first, without the soft-deleted note', async () => {
      const res = await get(homeroomH3, `/students/${busyH3}/notes`);
      expect(res.status).toBe(200);
      expect(Object.keys(res.body)).toEqual(['items']); // StudentNoteList: no pagination
      expect(res.body.items).toHaveLength(6);
      expect(res.body.items[0]).toMatchObject({
        studentId: busyH3,
        type: 'positive',
        severity: null,
        text: 'השתתף באופן פעיל בדיון הכיתתי.',
        visibleToParent: true,
      });
      const first = res.body.items[0];
      expect(first.authorId).toBeTruthy();
      expect(first.authorName).toBeTruthy(); // every note carries its author
      expect(first.createdAt).toBeTruthy();
      for (const hidden of ['institutionId', 'deletedAt', 'deleteReason']) {
        expect(first).not.toHaveProperty(hidden);
      }
      const dates = res.body.items.map((n: { createdAt: string }) => n.createdAt);
      expect([...dates].sort().reverse()).toEqual(dates);
      const texts = res.body.items.map((n: { text: string }) => n.text);
      expect(texts).not.toContain('הערה שנרשמה בטעות.');
    });

    it('shows an empty list for a student without notes, then adds a note with its author', async () => {
      const before = await get(homeroomH3, `/students/${emptyH3}/notes`);
      expect(before.body).toEqual({ items: [] });

      const created = await post(homeroomH3, emptyH3, {
        type: 'discipline',
        severity: 'high',
        text: 'הפרעה חמורה',
      });
      expect(created.status).toBe(201);
      expect(typeof created.body.id).toBe('string');

      const after = await get(homeroomH3, `/students/${emptyH3}/notes`);
      expect(after.body.items).toHaveLength(1);
      expect(after.body.items[0]).toMatchObject({
        id: created.body.id,
        type: 'discipline',
        severity: 'high',
        text: 'הפרעה חמורה',
        visibleToParent: false,
      });
      expect(after.body.items[0].authorName).toBeTruthy();
    });

    it('a scoped teacher reaches only students of their own class (same 403 as a missing student)', async () => {
      const other = await get(homeroomH3, `/students/${studentH1}/notes`);
      expect(other.status).toBe(403);
      expect(other.body.error.code).toBe('FORBIDDEN');
      const missing = await get(homeroomH3, '/students/64b0000000000000000000ff/notes');
      expect(missing.status).toBe(403);
      expect(missing.body.error.message).toBe(other.body.error.message);
      const writeOther = await post(homeroomH3, studentH1, { type: 'other', text: 'x' });
      expect(writeOther.status).toBe(403);
    });

    it('management gets 404 for a student that does not exist, and the secretary 403', async () => {
      const missing = await get(manager, '/students/64b0000000000000000000ff/notes');
      expect(missing.status).toBe(404);
      expect(missing.body.error.code).toBe('NOT_FOUND');
      expect((await get(secretary, `/students/${busyH3}/notes`)).status).toBe(403);
    });

    it('returns VALIDATION_ERROR details in Hebrew for a bad note', async () => {
      const res = await post(manager, busyH3, { type: 'bad', text: '' });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      const messages = res.body.error.details.map((d: { message: string }) => d.message);
      expect(messages).toEqual(expect.arrayContaining(['יש לבחור סוג הערה', 'חובה תיאור']));
    });
  });

  describe('S03 student card', () => {
    it('GET /students/:id returns the Student of the contract', async () => {
      const res = await get(manager, `/students/${busyH3}`);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id: busyH3, status: 'active' });
      for (const field of ['firstName', 'lastName', 'nationalId', 'classId']) {
        expect(res.body[field]).toBeTruthy();
      }
      expect(res.body.className).toBe('ח3');
      expect(Array.isArray(res.body.guardians)).toBe(true);
      expect(Array.isArray(res.body.tags)).toBe(true);
      expect(res.body).not.toHaveProperty('institutionId');
      expect(res.body).not.toHaveProperty('deletedAt');
    });

    it('className is null for a student without a class', async () => {
      const before = await Student.findById(emptyH3).lean();
      await Student.updateOne({ _id: emptyH3 }, { $unset: { classId: 1 } });
      const res = await get(manager, `/students/${emptyH3}`);
      expect(res.status).toBe(200);
      expect(res.body.className).toBeNull();
      await Student.updateOne({ _id: emptyH3 }, { classId: before!.classId });
    });

    it('GET /students/:id/tags returns { items } with the tags of the student', async () => {
      await Student.updateOne({ _id: busyH3 }, { tags: ['מעקב', 'תמיכה'] });
      const res = await get(homeroomH3, `/students/${busyH3}/tags`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ items: ['מעקב', 'תמיכה'] });
    });

    it('the secretary (full) reaches every student; a teacher only the students of their classes', async () => {
      expect((await get(secretary, `/students/${studentH1}`)).status).toBe(200);
      const other = await get(homeroomH3, `/students/${studentH1}`);
      expect(other.status).toBe(403);
      const missing = await get(homeroomH3, '/students/64b0000000000000000000ff');
      expect(missing.status).toBe(403);
      expect(missing.body.error.message).toBe(other.body.error.message);
    });

    it('management gets 404 for a student that does not exist', async () => {
      const res = await get(manager, '/students/64b0000000000000000000ff');
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it('does not show a student of another institution, and never a deleted student', async () => {
      const foreign = signToken({
        sub: '64b000000000000000000001',
        institutionId: String(new Types.ObjectId()),
        roles: ['management'],
      });
      expect((await get(foreign, `/students/${busyH3}`)).status).toBe(404);

      await Student.updateOne({ _id: emptyH3 }, { deletedAt: new Date() });
      expect((await get(manager, `/students/${emptyH3}`)).status).toBe(404);
      await Student.updateOne({ _id: emptyH3 }, { $unset: { deletedAt: 1 } });
    });

    it('a parent sees only their own child, and has no access to the notes', async () => {
      const parentId = new Types.ObjectId();
      await Student.updateOne(
        { _id: busyH3 },
        { guardians: [{ name: 'הורה לדוגמה', userId: parentId }] },
      );
      const parent = signToken({ sub: String(parentId), institutionId, roles: ['parent'] });
      expect((await get(parent, `/students/${busyH3}`)).status).toBe(200);
      expect((await get(parent, `/students/${busyH3}/tags`)).status).toBe(200);
      expect((await get(parent, `/students/${studentH1}`)).status).toBe(403);
      expect((await get(parent, `/students/${busyH3}/notes`)).status).toBe(403);
      // tags are a tool of the staff: the parent sees them but may not change them
      const add = await request(app)
        .post(`/api/students/${busyH3}/tags`)
        .set('Authorization', `Bearer ${parent}`)
        .send({ tag: 'מעקב' });
      expect(add.status).toBe(403);
      const remove = await request(app)
        .delete(`/api/students/${busyH3}/tags/${encodeURIComponent('מעקב')}`)
        .set('Authorization', `Bearer ${parent}`);
      expect(remove.status).toBe(403);
    });
  });

  describe('S03 tags (server B)', () => {
    const tagsUrl = (studentId: string, tag?: string) =>
      `/api/students/${studentId}/tags${tag ? `/${encodeURIComponent(tag)}` : ''}`;
    const addTag = (token: string, studentId: string, tag: string) =>
      request(app).post(tagsUrl(studentId)).set('Authorization', `Bearer ${token}`).send({ tag });
    const removeTag = (token: string, studentId: string, tag: string) =>
      request(app).delete(tagsUrl(studentId, tag)).set('Authorization', `Bearer ${token}`);

    it('adds a tag once, shows it in GET and in the student, and removes it', async () => {
      const before = (await get(homeroomH3, `/students/${emptyH3}/tags`)).body.items as string[];

      const added = await addTag(homeroomH3, emptyH3, '  תגית בדיקה ');
      expect(added.status).toBe(200);
      expect(added.body).toEqual({ items: [...before, 'תגית בדיקה'] });

      const again = await addTag(homeroomH3, emptyH3, 'תגית בדיקה');
      expect(again.body.items.filter((t: string) => t === 'תגית בדיקה')).toHaveLength(1);

      expect((await get(manager, `/students/${emptyH3}/tags`)).body.items).toContain('תגית בדיקה');
      expect((await Student.findById(emptyH3).lean())!.tags).toContain('תגית בדיקה');

      const removed = await removeTag(homeroomH3, emptyH3, 'תגית בדיקה');
      expect(removed.status).toBe(200);
      expect(removed.body).toEqual({ items: before });

      const missing = await removeTag(homeroomH3, emptyH3, 'תגית שלא קיימת');
      expect(missing.status).toBe(200);
      expect(missing.body).toEqual({ items: before });
    });

    it('a scoped teacher cannot change the tags of a student of another class', async () => {
      expect((await addTag(homeroomH3, studentH1, 'מעקב')).status).toBe(403);
      expect((await removeTag(homeroomH3, studentH1, 'מעקב')).status).toBe(403);
    });

    it('management gets 404 for a student that does not exist', async () => {
      const res = await addTag(manager, '64b0000000000000000000ff', 'מעקב');
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });
  });
});
