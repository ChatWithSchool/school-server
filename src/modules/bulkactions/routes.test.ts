import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';

const app = createApp();
const token = (roles: Parameters<typeof signToken>[0]['roles']) =>
  signToken({ sub: '64b000000000000000000001', institutionId: '64b000000000000000000002', roles });

const url = '/api/students/bulk';
const validBody = { action: 'addTag', studentIds: ['64b0000000000000000000a1'], tag: 'מצטיין' };

describe('POST /students/bulk (without a database)', () => {
  it('requires a token', async () => {
    const res = await request(app).post(url).send(validBody);
    expect(res.status).toBe(401);
  });
  it('rejects teacher access', async () => {
    const res = await request(app)
      .post(url)
      .set('Authorization', `Bearer ${token(['teacher'])}`)
      .send(validBody);
    expect(res.status).toBe(403);
  });
  it('rejects parent access', async () => {
    const res = await request(app)
      .post(url)
      .set('Authorization', `Bearer ${token(['parent'])}`)
      .send(validBody);
    expect(res.status).toBe(403);
  });
  it('rejects an invalid body with VALIDATION_ERROR', async () => {
    const res = await request(app)
      .post(url)
      .set('Authorization', `Bearer ${token(['management'])}`)
      .send({ action: 'addTag', studentIds: [] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
