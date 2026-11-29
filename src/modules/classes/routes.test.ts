import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';
import { createClassSchema } from './schema';

const app = createApp();
const token = (roles: Parameters<typeof signToken>[0]['roles']) =>
  signToken({
    sub: '64b000000000000000000001',
    institutionId: '64b000000000000000000002',
    roles,
  });

describe('classes (without a database)', () => {
  it('requires a token', async () => {
    const res = await request(app).get('/api/classes');
    expect(res.status).toBe(401);
  });

  it('rejects parent access to S04', async () => {
    const res = await request(app)
      .get('/api/classes')
      .set('Authorization', `Bearer ${token(['parent'])}`);
    expect(res.status).toBe(403);
  });

  it('rejects invalid pagination and sort query parameters', async () => {
    const res = await request(app)
      .get('/api/classes?page=0&sort=unknown')
      .set('Authorization', `Bearer ${token(['management'])}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('validates class creation fields', () => {
    expect(createClassSchema.safeParse({ name: '', grade: '' }).success).toBe(false);
    expect(createClassSchema.safeParse({ name: 'ז1', grade: 'ז' }).success).toBe(true);
    expect(
      createClassSchema.safeParse({
        name: 'ז1',
        grade: 'ז',
        homeroomTeacherId: 'not-an-object-id',
      }).success,
    ).toBe(false);
  });

  it('returns the contract validation error for a malformed teacher ID', async () => {
    const res = await request(app)
      .post('/api/classes')
      .set('Authorization', `Bearer ${token(['management'])}`)
      .send({ name: 'ז1', grade: 'ז', homeroomTeacherId: 'not-an-object-id' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('allows management to reach validation', async () => {
    const res = await request(app)
      .post('/api/classes')
      .set('Authorization', `Bearer ${token(['management'])}`)
      .send({ name: '', grade: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects write access for homeroom teachers', async () => {
    const res = await request(app)
      .post('/api/classes')
      .set('Authorization', `Bearer ${token(['homeroom'])}`)
      .send({ name: 'ז1', grade: 'ז' });
    expect(res.status).toBe(403);
  });
});
