import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';
import { createUseradminSchema } from './schema';

const app = createApp();
const token = (roles: Parameters<typeof signToken>[0]['roles']) =>
  signToken({ sub: '64b000000000000000000001', institutionId: '64b000000000000000000002', roles });

describe('A04 users (without a database)', () => {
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

  it('validates the body', () => {
    expect(createUseradminSchema.safeParse({ name: '' }).success).toBe(false);
    expect(createUseradminSchema.safeParse({ name: 'שם תקין' }).success).toBe(true);
  });
});