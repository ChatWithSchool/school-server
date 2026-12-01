import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';

// Write endpoints without a database: everything that is decided before the query runs.
// 401 (auth) -> 403 (authorize) -> 400 (validateBody, then the id check) all happen before MongoDB.
const app = createApp();
const token = (roles: Parameters<typeof signToken>[0]['roles']) =>
  signToken({
    sub: '64b000000000000000000001',
    institutionId: '64b000000000000000000002',
    roles,
  });
const valid = { title: 'ישיבת צוות', body: 'מחר בשעה 8' };

describe('announcements writes (without a database)', () => {
  it('POST requires a token', async () => {
    const res = await request(app).post('/api/announcements').send(valid);
    expect(res.status).toBe(401);
  });

  it('POST is forbidden for a read-only role (teacher has read on I10)', async () => {
    const res = await request(app)
      .post('/api/announcements')
      .set('Authorization', `Bearer ${token(['teacher'])}`)
      .send(valid);
    expect(res.status).toBe(403);
  });

  it('POST rejects an invalid body with the uniform error format', async () => {
    const res = await request(app)
      .post('/api/announcements')
      .set('Authorization', `Bearer ${token(['management'])}`)
      .send({ title: '', body: 'x', audience: 'parents' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const fields = res.body.error.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['title', 'audience']));
  });

  it('PUT rejects an id that is not an ObjectId', async () => {
    const res = await request(app)
      .put('/api/announcements/not-an-id')
      .set('Authorization', `Bearer ${token(['management'])}`)
      .send(valid);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_ID');
  });

  it('DELETE requires a token and write access', async () => {
    const id = '64b0000000000000000000aa';
    expect((await request(app).delete(`/api/announcements/${id}`)).status).toBe(401);
    const res = await request(app)
      .delete(`/api/announcements/${id}`)
      .set('Authorization', `Bearer ${token(['teacher'])}`);
    expect(res.status).toBe(403);
  });
});
