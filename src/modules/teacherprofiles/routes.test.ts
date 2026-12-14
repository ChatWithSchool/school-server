import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';
import { createTeacherprofileSchema } from './schema';

const app = createApp();
const ME = '64b000000000000000000001';
const COLLEAGUE = '64b0000000000000000000aa';
const token = (roles: Parameters<typeof signToken>[0]['roles']) =>
  signToken({ sub: ME, institutionId: '64b000000000000000000002', roles });

describe('teacherprofiles (without a database)', () => {
  it('GET /staff/:id requires a token', async () => {
    const res = await request(app).get(`/api/staff/${ME}`);
    expect(res.status).toBe(401);
  });

  it('GET /staff/:id is forbidden for a role without access', async () => {
    for (const role of ['parent', 'secretary', 'coordinator'] as const) {
      const res = await request(app)
        .get(`/api/staff/${ME}`)
        .set('Authorization', `Bearer ${token([role])}`);
      expect(res.status).toBe(403);
    }
  });

  it("GET /staff/:id: a teacher cannot open a colleague's card", async () => {
    const res = await request(app)
      .get(`/api/staff/${COLLEAGUE}`)
      .set('Authorization', `Bearer ${token(['teacher'])}`);
    expect(res.status).toBe(403);
  });

  it('GET /staff/:id rejects an invalid id with 400', async () => {
    const res = await request(app)
      .get('/api/staff/not-an-id')
      .set('Authorization', `Bearer ${token(['management'])}`);
    expect(res.status).toBe(400);
  });

  it('validates the body', () => {
    expect(createTeacherprofileSchema.safeParse({ name: '' }).success).toBe(false);
    expect(createTeacherprofileSchema.safeParse({ name: 'שם תקין' }).success).toBe(true);
  });
});
