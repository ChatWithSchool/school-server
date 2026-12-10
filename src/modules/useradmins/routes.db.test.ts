import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../app';
import { connectDb, disconnectDb } from '../../db/connect';
import { signToken } from '../../middleware/auth';
import { User } from '../../models/user.model';
import { seedCore } from '../../seed/core';

// Integration test: runs only when MONGODB_URI_TEST is set (a local MongoDB or the CI service).
// Its own database (<name>_a04), so another test file's dropDatabase does not delete its users.
const uri = process.env.MONGODB_URI_TEST?.replace(/\/([^/?]+)(\?|$)/, '/$1_a04$2');
const describeDb = uri ? describe : describe.skip;

describeDb('A04 409 rules (with a database)', () => {
  jest.setTimeout(60_000);
  const app = createApp();
  let auth = '';
  let managerId = '';
  let teacherId = '';

  beforeAll(async () => {
    await connectDb(uri);
    await mongoose.connection.dropDatabase();
    await seedCore();

    const manager = await User.findOne({ roles: 'management', status: 'active' }).lean();
    const secretary = await User.findOne({ roles: 'secretary', status: 'active' }).lean();
    const teacher = await User.findOne({ roles: ['teacher'], status: 'active' }).lean();
    managerId = String(manager!._id);
    teacherId = String(teacher!._id);

    // the seed has exactly one active manager in the institution
    const managers = await User.countDocuments({
      institutionId: manager!.institutionId,
      status: 'active',
      roles: 'management',
    });
    expect(managers).toBe(1);

    // a signed-in user with management rights who is not that manager, so the "self" rules
    // do not apply and the "last active manager" rule is the one that answers
    auth = `Bearer ${signToken({
      sub: String(secretary!._id),
      institutionId: String(manager!.institutionId),
      roles: ['management'],
    })}`;
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  it('blocks deactivating the last active manager (409)', async () => {
    const res = await request(app)
      .post(`/api/users/${managerId}/deactivate`)
      .set('Authorization', auth);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(res.body.error.message).toBe('אי אפשר להשבית את המנהל הפעיל האחרון במוסד');
    const manager = await User.findById(managerId).lean();
    expect(manager!.status).toBe('active');
  });

  it('blocks removing management from the last active manager (409)', async () => {
    const res = await request(app)
      .patch(`/api/users/${managerId}`)
      .set('Authorization', auth)
      .send({ roles: ['teacher'] });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('חייב להישאר לפחות מנהל פעיל אחד במוסד');
    const manager = await User.findById(managerId).lean();
    expect(manager!.roles).toContain('management');
  });

  it('deactivates a regular user (204)', async () => {
    const res = await request(app)
      .post(`/api/users/${teacherId}/deactivate`)
      .set('Authorization', auth);
    expect(res.status).toBe(204);
    const teacher = await User.findById(teacherId).lean();
    expect(teacher!.status).toBe('disabled');
  });
});
