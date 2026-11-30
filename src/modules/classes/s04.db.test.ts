import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../app';
import { connectDb, disconnectDb } from '../../db/connect';
import { signToken } from '../../middleware/auth';
import { Institution, SchoolClass } from '../../models';
import { seedCore } from '../../seed/core';

const uri = process.env.MONGODB_URI_TEST?.replace(/\/([^/?]+)(\?|$)/, '/$1_s04$2');
const describeDb = uri ? describe : describe.skip;

describeDb('S04 API contract (with a database)', () => {
  jest.setTimeout(60_000);
  const app = createApp();
  let institutionId = '';
  let homeroomTeacherId = '';
  let managementToken = '';

  beforeAll(async () => {
    await connectDb(uri);
    await mongoose.connection.dropDatabase();
    await seedCore();
    const institution = await Institution.findOne({ name: 'בית ספר לדוגמה' }).lean();
    if (!institution) throw new Error('S04 integration test seed did not create its institution');
    institutionId = String(institution._id);
    const schoolClass = await SchoolClass.findOne({
      institutionId,
      homeroomTeacherId: { $exists: true },
    }).lean();
    if (!schoolClass?.homeroomTeacherId) {
      throw new Error('S04 integration test seed did not create a homeroom class');
    }
    homeroomTeacherId = String(schoolClass.homeroomTeacherId);
    managementToken = signToken({
      sub: String(new mongoose.Types.ObjectId()),
      institutionId,
      roles: ['management'],
    });
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  it('returns a paged class response in the OpenAPI shape', async () => {
    const response = await request(app)
      .get('/api/classes?page=1&size=2&sort=name')
      .set('Authorization', `Bearer ${managementToken}`);

    expect(response.status).toBe(200);
    expect(Object.keys(response.body).sort()).toEqual(['items', 'page', 'size', 'total']);
    expect(response.body.items).toHaveLength(2);
    expect(Object.keys(response.body.items[0]).sort()).toEqual(
      ['grade', 'homeroomTeacherId', 'homeroomTeacherName', 'id', 'name', 'studentCount'].sort(),
    );
    expect(response.body.page).toBe(1);
    expect(response.body.size).toBe(2);
  });

  it('creates classes and groups and returns them using the same API shapes', async () => {
    const createdClass = await request(app)
      .post('/api/classes')
      .set('Authorization', `Bearer ${managementToken}`)
      .send({ name: 'S04 בדיקה', grade: 'י' });
    expect(createdClass.status).toBe(201);
    expect(typeof createdClass.body.id).toBe('string');

    const createdGroup = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${managementToken}`)
      .send({ name: 'S04 קבוצה לבדיקה', type: 'study' });
    expect(createdGroup.status).toBe(201);
    expect(typeof createdGroup.body.id).toBe('string');

    const classes = await request(app)
      .get('/api/classes?q=S04%20בדיקה')
      .set('Authorization', `Bearer ${managementToken}`);
    expect(classes.status).toBe(200);
    expect(classes.body.items).toHaveLength(1);
    expect(classes.body.items[0]).toMatchObject({
      id: createdClass.body.id,
      name: 'S04 בדיקה',
      grade: 'י',
      homeroomTeacherName: null,
      studentCount: 0,
    });

    const groups = await request(app)
      .get('/api/groups?q=S04%20קבוצה&type=study')
      .set('Authorization', `Bearer ${managementToken}`);
    expect(groups.status).toBe(200);
    expect(groups.body.items).toHaveLength(1);
    expect(Object.keys(groups.body.items[0]).sort()).toEqual(
      [
        'gradeLevel',
        'id',
        'memberCount',
        'name',
        'studentIds',
        'subjectId',
        'teacherId',
        'type',
      ].sort(),
    );
    expect(groups.body.items[0]).toMatchObject({
      id: createdGroup.body.id,
      studentIds: [],
      memberCount: 0,
    });

    const homeroomToken = signToken({
      sub: homeroomTeacherId,
      institutionId,
      roles: ['homeroom'],
    });
    const homeroomClasses = await request(app)
      .get('/api/classes?size=100')
      .set('Authorization', `Bearer ${homeroomToken}`);
    expect(homeroomClasses.status).toBe(200);
    const assignedClassIds = await SchoolClass.find({
      institutionId,
      homeroomTeacherId,
    })
      .select('_id')
      .lean();
    expect(homeroomClasses.body.items.map((item: { id: string }) => item.id).sort()).toEqual(
      assignedClassIds.map((schoolClass) => String(schoolClass._id)).sort(),
    );

    const homeroomGroups = await request(app)
      .get('/api/groups?size=100')
      .set('Authorization', `Bearer ${homeroomToken}`);
    expect(homeroomGroups.status).toBe(200);
    expect(homeroomGroups.body.items.map((item: { id: string }) => item.id)).not.toContain(
      createdGroup.body.id,
    );

    const classWrite = await request(app)
      .post('/api/classes')
      .set('Authorization', `Bearer ${homeroomToken}`)
      .send({ name: 'S04 homeroom write check', grade: '1' });
    const groupWrite = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${homeroomToken}`)
      .send({ name: 'S04 homeroom write check' });
    expect(classWrite.status).toBe(403);
    expect(groupWrite.status).toBe(403);
  });

  it('returns 409 DUPLICATE when a homeroom teacher is already assigned', async () => {
    const response = await request(app)
      .post('/api/classes')
      .set('Authorization', `Bearer ${managementToken}`)
      .send({
        name: 'S04 כיתה כפולה',
        grade: 'י',
        homeroomTeacherId,
      });

    expect(response.status).toBe(409);
    expect(response.body.error).toEqual({
      code: 'DUPLICATE',
      message: 'הרשומה כבר קיימת',
    });
  });
});
