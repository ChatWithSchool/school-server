import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../app';
import { connectDb, disconnectDb } from '../../db/connect';
import { DEMO_PASSWORD, STAFF, seedCore } from '../../seed/core';
import { stfFirst, stfLast, stfMail } from '../../seed/names';

// Integration test: runs only when MONGODB_URI_TEST is set (a local MongoDB or the CI service).
// Its own database (suffix _teachers), so it does not clash with other test files.
const uri = process.env.MONGODB_URI_TEST?.replace(/\/([^/?]+)(\?|$)/, '/$1_teachers$2');
const describeDb = uri ? describe : describe.skip;

describeDb('GET /api/teachers (with a database)', () => {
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
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  it('gives the coordinator the active teachers only, with id and name', async () => {
    const coordinator = STAFF.findIndex(([roles]) => roles.includes('coordinator'));
    const token = await login(stfMail(coordinator));
    const res = await request(app).get('/api/teachers').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);

    const expected = STAFF.map(([roles, , , status], i) => ({ roles, status, i }))
      .filter(
        (s) => s.status === 'active' && s.roles.some((r) => r === 'teacher' || r === 'homeroom'),
      )
      .map((s) => `${stfLast(s.i)} ${stfFirst(s.i)}`)
      .sort();
    const names = res.body.items.map(
      (t: { lastName: string; firstName: string }) => `${t.lastName} ${t.firstName}`,
    );
    expect([...names].sort()).toEqual(expected);
    // only the three contract fields, no contact details
    for (const t of res.body.items)
      expect(Object.keys(t).sort()).toEqual(['firstName', 'id', 'lastName']);
  });

  it('lets management in too', async () => {
    const token = await login(stfMail(0));
    const res = await request(app).get('/api/teachers').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeGreaterThan(0);
  });
});
