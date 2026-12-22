import mongoose, { Types } from 'mongoose';
import request from 'supertest';
import { createApp } from '../../app';
import { connectDb, disconnectDb } from '../../db/connect';
import { Grade, SchoolClass, StaffProfile, Subject, TeachingAssignment, User } from '../../models';
import { DEMO_PASSWORD, seedCore } from '../../seed/core';
import { stfMail } from '../../seed/names';
import { seedShared } from '../../seed/shared';

const uri = process.env.MONGODB_URI_TEST?.replace(/\/([^/?]+)(\?|$)/, '/$1_i06ta$2');
const describeDb = uri ? describe : describe.skip;

describeDb('PUT /classes/:id/teaching-assignments (with a database)', () => {
  jest.setTimeout(60_000);
  const app = createApp();
  let manager = '';
  let classId = '';
  const ids: Record<string, string> = {};

  const userId = async (i: number) => String((await User.findOne({ email: stfMail(i) }))!._id);
  const subjectId = async (code: string) => String((await Subject.findOne({ code }))!._id);
  const put = (subject: string, teacherId: string | null, id = classId) =>
    request(app)
      .put(`/api/classes/${id}/teaching-assignments`)
      .set('Authorization', `Bearer ${manager}`)
      .send({ subjectId: subject, teacherId });

  beforeAll(async () => {
    await connectDb(uri);
    await mongoose.connection.dropDatabase();
    await seedCore();
    await seedShared();
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: stfMail(0), password: DEMO_PASSWORD });
    manager = login.body.token;
    classId = String((await SchoolClass.findOne({ name: 'ח1' }))!._id);
    ids.MATH = await subjectId('MATH');
    ids.ENG = await subjectId('ENG');
    ids.secretary = await userId(1);
    ids.mathTeacher = await userId(2); // homeroom of ח1, teaches MATH there
    ids.engTeacher = await userId(8); // teaches ENG in ז1, ז2, ח1
    ids.coordinator = await userId(9); // coordinator + teacher of MATH
    ids.disabled = await userId(11);
  });

  afterAll(async () => {
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
      await disconnectDb();
    }
  });

  it('lists the seeded assignments of the class', async () => {
    const response = await request(app)
      .get(`/api/classes/${classId}/teaching-assignments`)
      .set('Authorization', `Bearer ${manager}`);

    expect(response.status).toBe(200);
    expect(response.body.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ classId, subjectId: ids.MATH, teacherId: ids.mathTeacher }),
        expect.objectContaining({ classId, subjectId: ids.ENG, teacherId: ids.engTeacher }),
      ]),
    );
  });

  it('replaces the teacher of a subject in the class and keeps the grades', async () => {
    const gradesBefore = await Grade.countDocuments();

    const response = await put(ids.MATH, ids.coordinator);

    expect(response.status).toBe(204);
    const math = await TeachingAssignment.find({ classId, subjectId: ids.MATH }).lean();
    expect(math.map((a) => String(a.teacherId))).toEqual([ids.coordinator]);
    expect(await Grade.countDocuments()).toBe(gradesBefore);

    // the change shows in the teacher profile
    const coordinator = await StaffProfile.findOne({ userId: ids.coordinator }).lean();
    expect(coordinator!.classIds.map(String)).toContain(classId);
    // the former teacher is the homeroom teacher of the class, so it stays in the profile
    const homeroom = await StaffProfile.findOne({ userId: ids.mathTeacher }).lean();
    expect(homeroom!.classIds.map(String)).toContain(classId);
  });

  it('lets one teacher teach many classes and a class have many teachers', async () => {
    const engElsewhere = await TeachingAssignment.countDocuments({
      teacherId: ids.engTeacher,
      classId: { $ne: classId },
    });

    expect((await put(ids.ENG, ids.engTeacher)).status).toBe(204);
    expect((await put(ids.ENG, ids.engTeacher)).status).toBe(204);

    expect(await TeachingAssignment.countDocuments({ classId, subjectId: ids.ENG })).toBe(1);
    expect(
      await TeachingAssignment.countDocuments({
        teacherId: ids.engTeacher,
        classId: { $ne: classId },
      }),
    ).toBe(engElsewhere);
    const teachers = await TeachingAssignment.distinct('teacherId', { classId });
    expect(teachers.length).toBeGreaterThan(1);
  });

  it('removes the assignment when teacherId is null, without deleting grades', async () => {
    const gradesBefore = await Grade.countDocuments();
    // a class of another year in the profile must survive the edit of this class
    const otherYearClass = new Types.ObjectId();
    await StaffProfile.updateOne(
      { userId: ids.engTeacher },
      { $addToSet: { classIds: otherYearClass } },
    );

    expect((await put(ids.ENG, null)).status).toBe(204);

    expect(await TeachingAssignment.countDocuments({ classId, subjectId: ids.ENG })).toBe(0);
    expect(await Grade.countDocuments()).toBe(gradesBefore);
    const eng = await StaffProfile.findOne({ userId: ids.engTeacher }).lean();
    const engClasses = eng!.classIds.map(String);
    expect(engClasses).not.toContain(classId);
    expect(engClasses).toContain(String(otherYearClass));
    // the other classes the ENG teacher teaches stay in the profile
    expect(engClasses.length).toBeGreaterThan(1);
  });

  it('keeps the class for a former teacher who still teaches another subject there', async () => {
    // the coordinator teaches MATH in the class (from an earlier test) and now also ENG
    expect((await put(ids.ENG, ids.coordinator)).status).toBe(204);
    expect((await put(ids.ENG, null)).status).toBe(204);

    const coordinator = await StaffProfile.findOne({ userId: ids.coordinator }).lean();
    expect(coordinator!.classIds.map(String)).toContain(classId);
  });

  it('returns 404 for a subject that is not in the institution', async () => {
    const response = await put(new Types.ObjectId().toHexString(), ids.engTeacher);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: { code: 'NOT_FOUND', message: 'המקצוע לא נמצא' } });
  });

  it('returns 404 for a teacher that is not in the institution', async () => {
    const response = await put(ids.MATH, new Types.ObjectId().toHexString());

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: { code: 'NOT_FOUND', message: 'המורה לא נמצא' } });
  });

  it.each(['secretary', 'disabled'])(
    'rejects a %s user of the institution as a teacher',
    async (who) => {
      const response = await put(ids.MATH, ids[who]);

      expect(response.status).toBe(400);
      expect(response.body.error).toEqual({
        code: 'VALIDATION_ERROR',
        message: 'הנתונים שנשלחו אינם תקינים',
        details: [{ field: 'teacherId', message: 'המשתמש אינו מורה פעיל' }],
      });
    },
  );

  it('returns 404 for a class that does not exist in the institution', async () => {
    const response = await put(ids.MATH, null, new Types.ObjectId().toHexString());

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });
});
