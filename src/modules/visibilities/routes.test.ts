import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';

const app = createApp();
const token = (roles: Parameters<typeof signToken>[0]['roles']) =>
  signToken({ sub: '64b000000000000000000001', institutionId: '64b000000000000000000002', roles });

describe('A09 roles and visibility (without a database)', () => {
  it('GET /roles requires a token', async () => {
    const res = await request(app).get('/api/roles');
    expect(res.status).toBe(401);
  });

  it('GET /roles is forbidden for a role without access', async () => {
    const res = await request(app)
      .get('/api/roles')
      .set('Authorization', `Bearer ${token(['teacher'])}`);
    expect(res.status).toBe(403);
  });

  it('GET /settings/visibility requires a token', async () => {
    const res = await request(app).get('/api/settings/visibility');
    expect(res.status).toBe(401);
  });

  it('GET /settings/visibility is forbidden for a role without access', async () => {
    const res = await request(app)
      .get('/api/settings/visibility')
      .set('Authorization', `Bearer ${token(['parent'])}`);
    expect(res.status).toBe(403);
  });
});