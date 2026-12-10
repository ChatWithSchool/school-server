import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';

const app = createApp();
const token = (roles: Parameters<typeof signToken>[0]['roles']) =>
  signToken({ sub: '64b000000000000000000001', institutionId: '64b000000000000000000002', roles });

const URL = '/api/reports/transcript/64b000000000000000000003';

describe('GET /api/reports/transcript/:studentId (without a database)', () => {
  it('requires a token', async () => {
    const res = await request(app).get(URL);
    expect(res.status).toBe(401);
  });

  it.each([['coordinator'], ['secretary'], ['teacher'], ['parent'], ['student']] as const)(
    'rejects %s, who has no access to G07',
    async (role) => {
      const res = await request(app)
        .get(URL)
        .set('Authorization', `Bearer ${token([role])}`);
      expect(res.status).toBe(403);
    },
  );

  it('rejects an invalid student id', async () => {
    const res = await request(app)
      .get('/api/reports/transcript/abc')
      .set('Authorization', `Bearer ${token(['management'])}`);
    expect(res.status).toBe(400);
  });

  it('rejects an invalid term id', async () => {
    const res = await request(app)
      .get(`${URL}?term=abc`)
      .set('Authorization', `Bearer ${token(['management'])}`);
    expect(res.status).toBe(400);
  });
});
