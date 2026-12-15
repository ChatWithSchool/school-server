import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';

const app = createApp();
const token = (roles: Parameters<typeof signToken>[0]['roles']) =>
  signToken({ sub: '64b000000000000000000001', institutionId: '64b000000000000000000002', roles });

const URL = '/api/grading/weights';

describe('GET /api/grading/weights (without a database)', () => {
  it('requires a token', async () => {
    const res = await request(app).get(URL);
    expect(res.status).toBe(401);
  });

  it.each([['secretary'], ['homeroom'], ['teacher'], ['parent'], ['student']] as const)(
    'rejects %s, who has no access to G06',
    async (role) => {
      const res = await request(app)
        .get(URL)
        .set('Authorization', `Bearer ${token([role])}`);
      expect(res.status).toBe(403);
    },
  );
});
