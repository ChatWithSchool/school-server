import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';
import { updateUserSchema } from './schema';

const app = createApp();
const token = (roles: Parameters<typeof signToken>[0]['roles']) =>
  signToken({ sub: '64b000000000000000000001', institutionId: '64b000000000000000000002', roles });

const USER_URL = '/api/users/64b000000000000000000003';
const valid = { roles: ['teacher'] };

describe('A04 users (without a database)', () => {
  // GET (server A)
  it('GET /users requires a token', async () => {
    const res = await request(app).get('/api/users');
    expect(res.status).toBe(401);
  });

  it('GET /users is forbidden for a role without access', async () => {
    const res = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${token(['teacher'])}`);
    expect(res.status).toBe(403);
  });

  it('GET /users is forbidden for a parent', async () => {
    const res = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${token(['parent'])}`);
    expect(res.status).toBe(403);
  });

  // PATCH /users/:id (server B)
  it('PATCH /users/:id requires a token', async () => {
    const res = await request(app).patch(USER_URL).send(valid);
    expect(res.status).toBe(401);
  });

  it('PATCH /users/:id is forbidden for a role without access', async () => {
    const res = await request(app)
      .patch(USER_URL)
      .set('Authorization', `Bearer ${token(['teacher'])}`)
      .send(valid);
    expect(res.status).toBe(403);
  });

  it('PATCH /users/:id rejects an empty roles list', async () => {
    const res = await request(app)
      .patch(USER_URL)
      .set('Authorization', `Bearer ${token(['management'])}`)
      .send({ roles: [] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('PATCH /users/:id rejects an invalid id', async () => {
    const res = await request(app)
      .patch('/api/users/not-an-id')
      .set('Authorization', `Bearer ${token(['management'])}`)
      .send(valid);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_ID');
  });

  // POST /users/:id/deactivate (server B)
  it('POST /users/:id/deactivate requires a token', async () => {
    const res = await request(app).post(`${USER_URL}/deactivate`);
    expect(res.status).toBe(401);
  });

  it('POST /users/:id/deactivate is forbidden for a role without access', async () => {
    const res = await request(app)
      .post(`${USER_URL}/deactivate`)
      .set('Authorization', `Bearer ${token(['teacher'])}`);
    expect(res.status).toBe(403);
  });

  it('POST /users/:id/deactivate rejects an invalid id', async () => {
    const res = await request(app)
      .post('/api/users/not-an-id/deactivate')
      .set('Authorization', `Bearer ${token(['management'])}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_ID');
  });

  // the body schema
  it('validates the body', () => {
    expect(updateUserSchema.safeParse({ roles: ['teacher'] }).success).toBe(true);
    expect(updateUserSchema.safeParse({ roles: [] }).success).toBe(false);
    expect(updateUserSchema.safeParse({ roles: ['king'] }).success).toBe(false);
    expect(updateUserSchema.safeParse({ roles: ['teacher', 'teacher'] }).success).toBe(false);
  });
});
