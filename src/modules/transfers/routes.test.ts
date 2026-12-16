import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';
import { ROLE_KEYS, type RoleKey } from '../../permissions';

// Without a database: everything that is decided before the first query.
const app = createApp();
const url = '/api/students/64b0000000000000000000aa/transfer';
const valid = { toClassId: '64b0000000000000000000bb', effectiveDate: '2026-10-20' };
const post = (role: RoleKey, path: string, body: object) =>
  request(app)
    .post(path)
    .set(
      'Authorization',
      `Bearer ${signToken({
        sub: '64b000000000000000000001',
        institutionId: '64b000000000000000000002',
        roles: [role],
      })}`,
    )
    .send(body);

describe('POST /students/:id/transfer (without a database)', () => {
  it('requires a token', async () => {
    expect((await request(app).post(url).send(valid)).status).toBe(401);
  });

  it.each(ROLE_KEYS.filter((r) => r !== 'management' && r !== 'secretary'))(
    'is forbidden for %s',
    async (role) => {
      expect((await post(role, url, valid)).status).toBe(403);
    },
  );

  it('rejects an invalid body, with the fields', async () => {
    const res = await post('secretary', url, { effectiveDate: '20/10/2026' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const fields = res.body.error.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['toClassId', 'effectiveDate']));
  });

  it('rejects an id that is not an ObjectId', async () => {
    const res = await post('management', '/api/students/abc/transfer', valid);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_ID');
  });
});
