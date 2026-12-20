import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';

const app = createApp();
const ID = '64b000000000000000000001';
const token = (roles: Parameters<typeof signToken>[0]['roles']) =>
  signToken({ sub: ID, institutionId: '64b000000000000000000002', roles });
const valid = { classId: ID, subjectId: ID, teacherId: ID, dayOfWeek: 0, period: 1 };

// every T02 endpoint: method, path, and a body that passes validation
const ENDPOINTS = [
  { method: 'get', path: '/api/lessons', body: undefined },
  { method: 'post', path: '/api/lessons', body: valid },
  { method: 'post', path: '/api/lessons/validate', body: valid },
  { method: 'put', path: `/api/lessons/${ID}`, body: valid },
  { method: 'delete', path: `/api/lessons/${ID}`, body: undefined },
] as const;

const send = (e: (typeof ENDPOINTS)[number], auth?: string) => {
  const req = request(app)[e.method](e.path);
  if (auth) req.set('Authorization', `Bearer ${auth}`);
  return e.body ? req.send(e.body) : req;
};

describe('lessons (without a database)', () => {
  it.each(ENDPOINTS)('$method $path requires a token', async (e) => {
    expect((await send(e)).status).toBe(401);
  });

  it.each(ENDPOINTS)('$method $path is forbidden for a role without access', async (e) => {
    for (const role of ['teacher', 'homeroom', 'secretary', 'parent'] as const) {
      expect((await send(e, token([role]))).status).toBe(403);
    }
  });

  it('GET /lessons rejects an invalid filter id with 400', async () => {
    for (const key of ['classId', 'teacherId', 'roomId']) {
      const res = await request(app)
        .get(`/api/lessons?${key}=not-an-id`)
        .set('Authorization', `Bearer ${token(['coordinator'])}`);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_ID');
    }
  });

  it.each([
    ['post', '/api/lessons'],
    ['post', '/api/lessons/validate'],
    ['put', `/api/lessons/${ID}`],
  ] as const)('%s %s rejects an invalid body with 400 VALIDATION_ERROR', async (method, path) => {
    const res = await request(app)
      [method](path)
      .set('Authorization', `Bearer ${token(['management'])}`)
      .send({ ...valid, period: 11 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it.each(['put', 'delete'] as const)(
    '%s /lessons/:id rejects an invalid id with 400',
    async (m) => {
      const res = await request(app)
        [m]('/api/lessons/not-an-id')
        .set('Authorization', `Bearer ${token(['coordinator'])}`)
        .send(valid);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_ID');
    },
  );
});
