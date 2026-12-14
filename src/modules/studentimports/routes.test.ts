import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';
import { ROLE_KEYS, type RoleKey } from '../../permissions';

// Without a database: everything that is decided before the first query.
const app = createApp();
const body = { fileName: 'students.csv', csv: 'a', jobId: '64b0000000000000000000aa' };
const post = (role: RoleKey, path: string, data: object) =>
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
    .send(data);
const denied = ROLE_KEYS.filter((r) => r !== 'management' && r !== 'secretary');

describe.each(['/api/students/import/validate', '/api/students/import/commit'])(
  'POST %s (without a database)',
  (path) => {
    it('requires a token', async () => {
      expect((await request(app).post(path).send(body)).status).toBe(401);
    });

    it('is forbidden for every role without access', async () => {
      for (const role of denied) expect((await post(role, path, body)).status).toBe(403);
    });

    it('rejects an invalid body, with the fields', async () => {
      const res = await post('secretary', path, { fileName: '' });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      const fields = res.body.error.details.map((d: { field: string }) => d.field);
      expect(fields).toEqual(expect.arrayContaining(['fileName', 'csv']));
    });
  },
);
