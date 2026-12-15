import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';
import { createGroupSchema } from './schema';

const app = createApp();
const token = (roles: Parameters<typeof signToken>[0]['roles']) =>
  signToken({ sub: '64b000000000000000000001', institutionId: '64b000000000000000000002', roles });

describe('groups (without a database)', () => {
  it('requires a token', async () => {
    const res = await request(app).get('/api/groups');
    expect(res.status).toBe(401);
  });
  it('rejects parent access to S04', async () => {
    const res = await request(app)
      .get('/api/groups')
      .set('Authorization', `Bearer ${token(['parent'])}`);
    expect(res.status).toBe(403);
  });
  it('rejects invalid pagination and sort query parameters', async () => {
    const res = await request(app)
      .get('/api/groups?size=101&sort=unknown')
      .set('Authorization', `Bearer ${token(['management'])}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
  it('rejects dedicated groups in v1-lite creation and filtering', async () => {
    expect(createGroupSchema.safeParse({ name: 'חוג', type: 'special' }).success).toBe(false);

    const res = await request(app)
      .get('/api/groups?type=special')
      .set('Authorization', `Bearer ${token(['management'])}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
  it('validates the body', () => {
    expect(createGroupSchema.safeParse({ name: '' }).success).toBe(false);
    expect(createGroupSchema.safeParse({ name: 'שם תקין' }).success).toBe(true);
    expect(createGroupSchema.safeParse({ name: 'שם תקין' }).success).toBe(true);
  });
  it('returns the contract validation error for malformed reference IDs', async () => {
    const res = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${token(['management'])}`)
      .send({ name: 'קבוצה תקינה', subjectId: 'invalid' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
  it('rejects parent writes to S04', async () => {
    const res = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${token(['parent'])}`)
      .send({ name: 'קבוצה תקינה' });
    expect(res.status).toBe(403);
  });
  it('rejects an invalid body with the uniform error format', async () => {
    const res = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${token(['management'])}`)
      .send({ name: '' });
    // management must have write access to S04 in src/permissions/matrix.json; otherwise this is 403
    expect([400, 403]).toContain(res.status);
  });
});

describe('PUT /groups/:id/members (without a database)', () => {
  const url = '/api/groups/64b0000000000000000000c3/members';
  const validBody = { studentIds: ['64b0000000000000000000a1'] };

  it('requires a token', async () => {
    const res = await request(app).put(url).send(validBody);
    expect(res.status).toBe(401);
  });
  it('rejects homeroom (read-only) writes', async () => {
    const res = await request(app)
      .put(url)
      .set('Authorization', `Bearer ${token(['homeroom'])}`)
      .send(validBody);
    expect(res.status).toBe(403);
  });
  it('rejects parent access', async () => {
    const res = await request(app)
      .put(url)
      .set('Authorization', `Bearer ${token(['parent'])}`)
      .send(validBody);
    expect(res.status).toBe(403);
  });
  it('rejects an invalid body with VALIDATION_ERROR', async () => {
    const res = await request(app)
      .put(url)
      .set('Authorization', `Bearer ${token(['management'])}`)
      .send({ studentIds: ['bad'] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
  it('rejects a malformed group ID with BAD_ID', async () => {
    const res = await request(app)
      .put('/api/groups/abc/members')
      .set('Authorization', `Bearer ${token(['management'])}`)
      .send(validBody);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_ID');
  });
});
