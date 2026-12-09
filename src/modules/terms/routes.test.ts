import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';
import type { RoleKey } from '../../permissions';

const app = createApp();
const tokenFor = (roles: RoleKey[]) =>
  signToken({ sub: '64b000000000000000000001', institutionId: '64b000000000000000000002', roles });

describe('GET /api/terms (no database needed)', () => {
  it('requires a token', async () => {
    const res = await request(app).get('/api/terms');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  // Every signed-in role reads the terms (the term selector in G02 and G08). A bad yearId gets to
  // the route's own check before the database, so a 400 shows the role was let through.
  it.each([['student'], ['parent'], ['teacher'], ['secretary']] as RoleKey[][])(
    'lets a %s through',
    async (role) => {
      const res = await request(app)
        .get('/api/terms?yearId=abc')
        .set('Authorization', `Bearer ${tokenFor([role])}`);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_ID');
    },
  );
});
