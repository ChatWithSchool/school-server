import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';
import type { RoleKey } from '../../permissions';

const app = createApp();
const bearer = (role: RoleKey) =>
  `Bearer ${signToken({
    sub: '64b000000000000000000001',
    institutionId: '64b000000000000000000002',
    roles: [role],
  })}`;

const institution = {
  name: 'תיכון הדוגמה',
  type: 'high',
  yearName: 'תשפ"ז',
  yearStartDate: '2026-09-01',
  yearEndDate: '2027-06-30',
};
const structure = { gradeLevels: [{ name: 'ז', order: 7, classCount: 2 }] };

describe.each([
  ['/api/institutions', institution, { ...institution, name: '' }, 'name'],
  [
    '/api/institutions/64b000000000000000000002/structure',
    structure,
    { gradeLevels: [] },
    'gradeLevels',
  ],
])('POST %s (no database needed)', (url, valid, invalid, field) => {
  it('requires a token', async () => {
    const res = await request(app).post(url).send(valid);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it.each<RoleKey>(['coordinator', 'secretary', 'homeroom', 'teacher', 'parent', 'student'])(
    'is forbidden for %s',
    async (role) => {
      const res = await request(app).post(url).set('Authorization', bearer(role)).send(valid);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    },
  );

  it('rejects an invalid body with the field in details', async () => {
    const res = await request(app)
      .post(url)
      .set('Authorization', bearer('management'))
      .send(invalid);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details[0].field).toBe(field);
  });
});

describe('POST /api/institutions/:id/structure: the id in the path', () => {
  const post = (id: string) =>
    request(app)
      .post(`/api/institutions/${id}/structure`)
      .set('Authorization', bearer('management'))
      .send(structure);

  it('rejects an id that is not an ObjectId', async () => {
    const res = await post('abc');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_ID');
  });

  it('returns 404 for another institution', async () => {
    const res = await post('64b0000000000000000000aa');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
