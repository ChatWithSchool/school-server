import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';
import { createLessonSchema } from './schema';

const app = createApp();
const token = (roles: Parameters<typeof signToken>[0]['roles']) =>
  signToken({ sub: '64b000000000000000000001', institutionId: '64b000000000000000000002', roles });

describe('lessons (without a database)', () => {
  it('GET /lessons requires a token', async () => {
    const res = await request(app).get('/api/lessons');
    expect(res.status).toBe(401);
  });

  it('GET /lessons is forbidden for a role without access', async () => {
    for (const role of ['teacher', 'homeroom', 'secretary', 'parent'] as const) {
      const res = await request(app)
        .get('/api/lessons')
        .set('Authorization', `Bearer ${token([role])}`);
      expect(res.status).toBe(403);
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

  it('validates the body', () => {
    expect(createLessonSchema.safeParse({ name: '' }).success).toBe(false);
    expect(createLessonSchema.safeParse({ name: 'שם תקין' }).success).toBe(true);
  });
});
