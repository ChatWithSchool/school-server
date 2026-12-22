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

  it.each(['2026-02-31', '2026-13-01', 'abc'])('rejects the day %s', async (from) => {
    const res = await request(app)
      .get(`/api/events?from=${from}`)
      .set('Authorization', `Bearer ${tokenFor(['management'])}`);
    expect(res.status).toBe(400);
  });
});

const valid = {
  title: 'טיול שנתי',
  type: 'event',
  startDate: '2027-03-01',
  endDate: '2027-03-02',
  gradeLevels: ['ח'],
};
const ID = '64b0000000000000000000aa';

describe.each([
  ['post', '/api/events'],
  ['put', `/api/events/${ID}`],
  ['delete', `/api/events/${ID}`],
] as const)('%s %s (no database needed)', (method, url) => {
  const send = (role: RoleKey) =>
    request(app)
      [method](url)
      .set('Authorization', `Bearer ${tokenFor([role])}`)
      .send(valid);

  it('requires a token', async () => {
    const res = await request(app)[method](url).send(valid);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it.each<RoleKey>(['coordinator', 'secretary', 'homeroom', 'teacher'])(
    'is read-only for %s',
    async (role) => {
      const res = await send(role);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('READ_ONLY');
    },
  );

  it.each<RoleKey>(['parent', 'student'])('is forbidden for %s', async (role) => {
    const res = await send(role);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});

describe.each([
  ['post', '/api/events'],
  ['put', `/api/events/${ID}`],
] as const)('%s %s: the body', (method, url) => {
  it('rejects an invalid body with the field in details', async () => {
    const res = await request(app)
      [method](url)
      .set('Authorization', `Bearer ${tokenFor(['management'])}`)
      .send({ ...valid, title: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details[0].field).toBe('title');
  });
});

it.each(['put', 'delete'] as const)('%s /api/events/abc returns 400 BAD_ID', async (method) => {
  const res = await request(app)
    [method]('/api/events/abc')
    .set('Authorization', `Bearer ${tokenFor(['management'])}`)
    .send(valid);
  expect(res.status).toBe(400);
  expect(res.body.error.code).toBe('BAD_ID');
});
