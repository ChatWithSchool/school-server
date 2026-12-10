import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';
import type { RoleKey } from '../../permissions';

const app = createApp();
const tokenFor = (roles: RoleKey[]) =>
  signToken({ sub: '64b000000000000000000001', institutionId: '64b000000000000000000002', roles });

describe('GET /api/schedule/template authorization', () => {
  it('requires authentication', async () => {
    const response = await request(app).get('/api/schedule/template');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('denies roles without T04 access', async () => {
    const response = await request(app)
      .get('/api/schedule/template')
      .set('Authorization', `Bearer ${tokenFor(['teacher'])}`);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it.each<RoleKey>(['coordinator', 'secretary', 'homeroom', 'parent', 'student'])(
    'denies the %s role in the standard error format',
    async (role) => {
      const response = await request(app)
        .get('/api/schedule/template')
        .set('Authorization', `Bearer ${tokenFor([role])}`);

      expect(response.status).toBe(403);
      expect(response.body).toEqual({
        error: { code: 'FORBIDDEN', message: 'אין הרשאה לפעולה זו' },
      });
    },
  );

  it('rejects an invalid token', async () => {
    const response = await request(app)
      .get('/api/schedule/template')
      .set('Authorization', 'Bearer not-a-token');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('INVALID_TOKEN');
  });
});

describe('T04 import endpoints (deferred from v1-lite)', () => {
  it.each(['/api/schedule/import/validate', '/api/schedule/import/commit'])(
    '%s is not built',
    async (path) => {
      const response = await request(app)
        .post(path)
        .set('Authorization', `Bearer ${tokenFor(['management'])}`)
        .send({});

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('NOT_FOUND');
    },
  );
});
