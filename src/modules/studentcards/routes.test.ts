import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';
import type { RoleKey } from '../../permissions';

// No database needed: every case below is answered before the first query.
const app = createApp();
const token = (roles: RoleKey[]) =>
  signToken({ sub: '64b000000000000000000001', institutionId: '64b000000000000000000002', roles });
const auth = (roles: RoleKey[]) => ({ Authorization: `Bearer ${token(roles)}` });
const ID = '64b000000000000000000003';

describe('student card and notes endpoints (without a database)', () => {
  it.each([
    ['GET', `/api/students/${ID}`],
    ['GET', `/api/students/${ID}/tags`],
    ['GET', `/api/students/${ID}/notes`],
    ['POST', `/api/students/${ID}/notes`],
  ])('401 without a token: %s %s', async (method, url) => {
    const res = await request(app)[method.toLowerCase() as 'get' | 'post'](url);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it.each<RoleKey>(['student', 'coordinator'])(
    '403 on the student card for the %s role',
    async (role) => {
      for (const url of [`/api/students/${ID}`, `/api/students/${ID}/tags`]) {
        const res = await request(app)
          .get(url)
          .set(auth([role]));
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('FORBIDDEN');
      }
    },
  );

  it.each<RoleKey>(['parent', 'student', 'secretary'])(
    '403 on the notes for the %s role (S06 is not in the matrix for it)',
    async (role) => {
      const get = await request(app)
        .get(`/api/students/${ID}/notes`)
        .set(auth([role]));
      expect(get.status).toBe(403);
      expect(get.body.error.code).toBe('FORBIDDEN');
      const post = await request(app)
        .post(`/api/students/${ID}/notes`)
        .set(auth([role]))
        .send({ type: 'positive', text: 'x' });
      expect(post.status).toBe(403);
    },
  );

  it('400 BAD_ID for an id that is not an ObjectId', async () => {
    for (const url of ['/api/students/123/tags', '/api/students/123/notes']) {
      const res = await request(app)
        .get(url)
        .set(auth(['management']));
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('BAD_ID');
    }
  });

  it('does not answer paths of other modules, such as /students/check-duplicate', async () => {
    const res = await request(app)
      .get('/api/students/check-duplicate')
      .set(auth(['management']));
    expect(res.body?.error?.code).not.toBe('BAD_ID');
  });

  it('400 VALIDATION_ERROR for a note without a type and a text', async () => {
    const res = await request(app)
      .post(`/api/students/${ID}/notes`)
      .set(auth(['homeroom']))
      .send({});
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const fields = res.body.error.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['type', 'text']));
  });
});
