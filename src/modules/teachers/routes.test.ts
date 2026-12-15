import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';
import type { RoleKey } from '../../permissions';

const app = createApp();
const tokenFor = (roles: RoleKey[]) =>
  signToken({ sub: '64b000000000000000000001', institutionId: '64b000000000000000000002', roles });

describe('GET /api/teachers (no database needed)', () => {
  it('requires a token', async () => {
    const res = await request(app).get('/api/teachers');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  // Only I06 and T02 count. A secretary has I04 (read) but neither of them.
  it.each([['secretary'], ['homeroom'], ['teacher'], ['parent'], ['student']] as RoleKey[][])(
    'rejects a %s',
    async (role) => {
      const res = await request(app)
        .get('/api/teachers')
        .set('Authorization', `Bearer ${tokenFor([role])}`);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    },
  );
});
