import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';

const app = createApp();
const token = (roles: Parameters<typeof signToken>[0]['roles']) =>
  signToken({ sub: '64b000000000000000000001', institutionId: '64b000000000000000000002', roles });

const URL = '/api/assessments/64b000000000000000000003/grades';

describe('GET /api/assessments/:id/grades (without a database)', () => {
  it('requires a token', async () => {
    const res = await request(app).get(URL);
    expect(res.status).toBe(401);
  });

  it('rejects a role without access to G01', async () => {
    const res = await request(app)
      .get(URL)
      .set('Authorization', `Bearer ${token(['parent'])}`);
    expect(res.status).toBe(403);
  });

  it('rejects an invalid assessment id with the uniform error format', async () => {
    const res = await request(app)
      .get('/api/assessments/abc/grades')
      .set('Authorization', `Bearer ${token(['management'])}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_ID');
  });
});

const auth = (roles: Parameters<typeof signToken>[0]['roles']) => ({
  Authorization: `Bearer ${token(roles)}`,
});
const BULK = `${URL}/bulk`;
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

  it('rejects feedback that is only spaces', async () => {
    const res = await request(app)
      .post(FEEDBACK)
      .set(auth(['teacher']))
      .send({ text: '   ' });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('text');
  });
});
