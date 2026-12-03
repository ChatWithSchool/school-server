import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';

const app = createApp();
const token = (roles: Parameters<typeof signToken>[0]['roles']) =>
  signToken({ sub: '64b000000000000000000001', institutionId: '64b000000000000000000002', roles });

describe('students (without a database)', () => {
  it('requires a token', async () => {
    const res = await request(app).get('/api/students');
    expect(res.status).toBe(401);
  });

  it('is forbidden for a role without access', async () => {
    const res = await request(app)
      .get('/api/students')
      .set('Authorization', `Bearer ${token(['parent'])}`);
    expect(res.status).toBe(403);
  });

  it('rejects an invalid class id', async () => {
    const res = await request(app)
      .get('/api/students?class=abc')
      .set('Authorization', `Bearer ${token(['management'])}`); // תפקיד עם גישה ל-S01
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('GET /students/check-duplicate requires a token', async () => {
    const res = await request(app).get('/api/students/check-duplicate?nationalId=000000018');
    expect(res.status).toBe(401);
  });

  it('GET /students/check-duplicate is forbidden for a role without access', async () => {
    const res = await request(app)
      .get('/api/students/check-duplicate?nationalId=000000018')
      .set('Authorization', `Bearer ${token(['parent'])}`); // תפקיד בלי גישה ל-S02
    expect(res.status).toBe(403);
  });

  it('GET /students/check-duplicate rejects an invalid national id', async () => {
    const res = await request(app)
      .get('/api/students/check-duplicate?nationalId=123')
      .set('Authorization', `Bearer ${token(['management'])}`); // תפקיד עם גישה ל-S02
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
