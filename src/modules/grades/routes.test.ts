import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';
import type { RoleKey } from '../../permissions';

const app = createApp();

const tokenFor = (roles: RoleKey[], sub = '64b000000000000000000001') =>
  signToken({
    sub,
    institutionId: '64b000000000000000000002',
    roles,
  });

const ASSESSMENT_GRADES_URL = '/api/assessments/64b000000000000000000003/grades';

describe('GET /api/assessments/:id/grades (without a database)', () => {
  it('requires a token', async () => {
    const res = await request(app).get(ASSESSMENT_GRADES_URL);
    expect(res.status).toBe(401);
  });

  it('rejects a role without access to G01', async () => {
    const res = await request(app)
      .get(ASSESSMENT_GRADES_URL)
      .set('Authorization', `Bearer ${tokenFor(['parent'])}`);
    expect(res.status).toBe(403);
  });

  it('rejects an invalid assessment id with the uniform error format', async () => {
    const res = await request(app)
      .get('/api/assessments/abc/grades')
      .set('Authorization', `Bearer ${tokenFor(['management'])}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_ID');
  });
});

describe('GET /api/students/:id/grades (no database needed)', () => {
  const validStudentId = '64b000000000000000000010';

  it('requires a token', async () => {
    const res = await request(app).get(`/api/students/${validStudentId}/grades`);
    expect(res.status).toBe(401);
  });

  it('returns 400 BAD_ID for an invalid student id', async () => {
    const res = await request(app)
      .get('/api/students/invalid-id/grades')
      .set('Authorization', `Bearer ${tokenFor(['management'])}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_ID');
  });

  it('returns 400 BAD_ID for an invalid term query param', async () => {
    const res = await request(app)
      .get(`/api/students/${validStudentId}/grades?term=invalid-term`)
      .set('Authorization', `Bearer ${tokenFor(['management'])}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_ID');
  });

  it('is forbidden for a role without access to G02', async () => {
    const res = await request(app)
      .get(`/api/students/${validStudentId}/grades`)
      .set('Authorization', `Bearer ${tokenFor(['secretary'])}`);
    expect(res.status).toBe(403);
  });
});

const auth = (roles: RoleKey[]) => ({ Authorization: `Bearer ${tokenFor(roles)}` });
const BULK = `${ASSESSMENT_GRADES_URL}/bulk`;
const STUDENT = '64b000000000000000000005';

describe('PUT /api/assessments/:id/grades/bulk (without a database)', () => {
  const body = { items: [{ studentId: STUDENT, score: 90 }] };

  it('requires a token', async () => {
    expect((await request(app).put(BULK).send(body)).status).toBe(401);
  });

  it('rejects management, which has read-only access to G01', async () => {
    const res = await request(app)
      .put(BULK)
      .set(auth(['management']))
      .send(body);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('READ_ONLY');
  });

  it('rejects an invalid assessment id with BAD_ID', async () => {
    const res = await request(app)
      .put('/api/assessments/abc/grades/bulk')
      .set(auth(['teacher']))
      .send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_ID');
  });

  it.each([
    ['out of range', 101],
    ['negative', -1],
    ['not a number', 'abc'],
  ])('blocks a score that is %s, pointing at the cell', async (_label, score) => {
    const res = await request(app)
      .put(BULK)
      .set(auth(['teacher']))
      .send({
        items: [
          { studentId: STUDENT, score: 80 },
          { studentId: '64b000000000000000000006', score },
        ],
      });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toEqual([expect.objectContaining({ field: 'items.1.score' })]);
  });

  it.each([
    ['items is missing', {}, 'items'],
    ['an item has no score', { items: [{ studentId: STUDENT }] }, 'items.0.score'],
  ])('rejects a body where %s', async (_label, sent, field) => {
    const res = await request(app)
      .put(BULK)
      .set(auth(['teacher']))
      .send(sent);
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([expect.objectContaining({ field })]);
  });

  it('rejects a student that appears twice', async () => {
    const res = await request(app)
      .put(BULK)
      .set(auth(['teacher']))
      .send({
        items: [
          { studentId: STUDENT, score: 1 },
          { studentId: STUDENT, score: 2 },
        ],
      });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('items.1.studentId');
  });
});

const FEEDBACK = '/api/grades/64b000000000000000000004/feedback';

describe('POST /api/grades/:id/feedback (without a database)', () => {
  it('requires a token', async () => {
    expect((await request(app).post(FEEDBACK).send({ text: 'יפה' })).status).toBe(401);
  });

  it('rejects management, which has read-only access to G01', async () => {
    const res = await request(app)
      .post(FEEDBACK)
      .set(auth(['management']))
      .send({ text: 'יפה' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('READ_ONLY');
  });

  it('rejects an invalid grade id with BAD_ID', async () => {
    const res = await request(app)
      .post('/api/grades/abc/feedback')
      .set(auth(['teacher']))
      .send({ text: 'יפה' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_ID');
  });

  it.each([
    ['is only spaces', { text: '   ' }],
    ['is missing', {}],
  ])('rejects feedback text that %s', async (_label, sent) => {
    const res = await request(app)
      .post(FEEDBACK)
      .set(auth(['teacher']))
      .send(sent);
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('text');
  });
});
