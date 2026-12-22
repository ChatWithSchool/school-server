import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';
import type { RoleKey } from '../../permissions';

// No database needed: every case below is answered before the first query.
const app = createApp();
const auth = (roles: RoleKey[]) => ({
  Authorization: `Bearer ${signToken({
    sub: '64b000000000000000000001',
    institutionId: '64b000000000000000000002',
    roles,
  })}`,
});
const URL = '/api/students/64b000000000000000000003/summary';

describe('GET /students/:id/summary (without a database)', () => {
  it('401 without a token', async () => {
    const res = await request(app).get(URL);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it.each<RoleKey>(['student', 'coordinator'])('403 for the %s role (not in S03)', async (role) => {
    const res = await request(app)
      .get(URL)
      .set(auth([role]));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('400 BAD_ID for an id that is not an ObjectId', async () => {
    const res = await request(app)
      .get('/api/students/123/summary')
      .set(auth(['management']));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_ID');
  });
});
