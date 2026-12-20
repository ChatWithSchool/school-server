import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';
import type { RoleKey } from '../../permissions';

const app = createApp();
const ID = '64b000000000000000000009';

const tokenFor = (roles: RoleKey[], sub = '64b000000000000000000001') =>
  signToken({
    sub,
    institutionId: '64b000000000000000000002',
    roles,
  });

describe('GET /api/assessments (without a database)', () => {
  it('requires a token', async () => {
    const res = await request(app).get('/api/assessments');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('is forbidden to a role without G04', async () => {
    const res = await request(app)
      .get('/api/assessments')
      .set('Authorization', `Bearer ${tokenFor(['parent'])}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('rejects an invalid page size with the uniform error format', async () => {
    const res = await request(app)
      .get('/api/assessments?size=1000')
      .set('Authorization', `Bearer ${tokenFor(['management'])}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('POST and PUT /api/assessments (without a database)', () => {
  const body = { title: 'מבחן', type: 'exam', classId: ID, subjectId: ID };
  const writes = [
    ['POST', () => request(app).post('/api/assessments')],
    ['PUT', () => request(app).put(`/api/assessments/${ID}`)],
  ] as const;

  it.each(writes)('%s requires a token', async (_name, send) => {
    const res = await send().send(body);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it.each(writes)('%s is forbidden to a role without G04', async (_name, send) => {
    const res = await send()
      .set('Authorization', `Bearer ${tokenFor(['secretary'])}`)
      .send(body);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it.each(writes)('%s checks the body, field by field', async (_name, send) => {
    const res = await send()
      .set('Authorization', `Bearer ${tokenFor(['teacher'])}`)
      .send({ title: 'x', type: 'essay', classId: 'abc', weight: 150, date: '2026-02-30' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const fields = (res.body.error.details as { field: string }[]).map((d) => d.field).sort();
    expect(fields).toEqual(['classId', 'date', 'subjectId', 'title', 'type', 'weight']);
  });
});

describe('GET /api/assessments/:id/stats (no database needed)', () => {
  const validAssessmentId = '64b000000000000000000020';

  it('requires a token', async () => {
    const res = await request(app).get(`/api/assessments/${validAssessmentId}/stats`);
    expect(res.status).toBe(401);
  });

  it('returns 400 BAD_ID for an invalid assessment id', async () => {
    const res = await request(app)
      .get('/api/assessments/invalid-id/stats')
      .set('Authorization', `Bearer ${tokenFor(['management'])}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_ID');
  });

  it('is forbidden for a role without access to G05', async () => {
    const res = await request(app)
      .get(`/api/assessments/${validAssessmentId}/stats`)
      .set('Authorization', `Bearer ${tokenFor(['student'])}`);
    expect(res.status).toBe(403);
  });
});
