import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';

const app = createApp();
const token = (roles: Parameters<typeof signToken>[0]['roles']) =>
  signToken({ sub: '64b000000000000000000001', institutionId: '64b000000000000000000002', roles });

// גוף תקין לפי StudentInput, כדי להגיע לבדיקות שאחרי הוולידציה
const validBody = {
  firstName: 'נועם',
  lastName: 'כהן',
  nationalId: '000000018',
  classId: '64b000000000000000000003',
  guardians: [{ name: 'רונית כהן', phone: '050-1234567' }],
};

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

  // POST /students
  it('POST /students requires a token', async () => {
    const res = await request(app).post('/api/students').send(validBody);
    expect(res.status).toBe(401);
  });

  it('POST /students is forbidden for a role without access', async () => {
    const res = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${token(['teacher'])}`) // למורה אין גישה ל-S02
      .send(validBody);
    expect(res.status).toBe(403);
  });

  it('POST /students rejects an invalid body', async () => {
    const res = await request(app)
      .post('/api/students')
      .set('Authorization', `Bearer ${token(['management'])}`)
      .send({ firstName: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  // PUT /students/:id
  it('PUT /students/:id requires a token', async () => {
    const res = await request(app).put('/api/students/64b000000000000000000004').send(validBody);
    expect(res.status).toBe(401);
  });

  it('PUT /students/:id is forbidden for a role without access', async () => {
    const res = await request(app)
      .put('/api/students/64b000000000000000000004')
      .set('Authorization', `Bearer ${token(['teacher'])}`)
      .send(validBody);
    expect(res.status).toBe(403);
  });

  it('PUT /students/:id rejects an invalid body', async () => {
    const res = await request(app)
      .put('/api/students/64b000000000000000000004')
      .set('Authorization', `Bearer ${token(['management'])}`)
      .send({ ...validBody, nationalId: '123456789' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('PUT /students/:id rejects an id that is not an ObjectId', async () => {
    const res = await request(app)
      .put('/api/students/abc')
      .set('Authorization', `Bearer ${token(['management'])}`)
      .send(validBody);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_ID');
  });
});
