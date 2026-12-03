import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';
import type { RoleKey } from '../../permissions';

const app = createApp();
const tokenFor = (roles: RoleKey[]) =>
  signToken({ sub: '64b000000000000000000001', institutionId: '64b000000000000000000002', roles });

describe('GET /api/events (no database needed)', () => {
  it('requires a token', async () => {
    const res = await request(app).get('/api/events');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('is forbidden for a role without access to I07', async () => {
    const res = await request(app)
      .get('/api/events')
      .set('Authorization', `Bearer ${tokenFor(['student'])}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('rejects a malformed date range before touching the database', async () => {
    const res = await request(app)
      .get('/api/events?from=2026-09-01&to=2026-08-01')
      .set('Authorization', `Bearer ${tokenFor(['management'])}`);
    expect(res.status).toBe(400);
  });

  it('rejects a day that does not exist', async () => {
    const res = await request(app)
      .get('/api/events?from=2026-02-31')
      .set('Authorization', `Bearer ${tokenFor(['management'])}`);
    expect(res.status).toBe(400);
  });
});
