import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';
import { staffUpdateSchema } from './schema';

const app = createApp();
const ME = '64b000000000000000000001';
const COLLEAGUE = '64b0000000000000000000aa';
const token = (roles: Parameters<typeof signToken>[0]['roles']) =>
  signToken({ sub: ME, institutionId: '64b000000000000000000002', roles });

describe('teacherprofiles (without a database)', () => {
  it('GET /staff/:id requires a token', async () => {
    const res = await request(app).get(`/api/staff/${ME}`);
    expect(res.status).toBe(401);
  });

  it('GET /staff/:id is forbidden for a role without access', async () => {
    for (const role of ['parent', 'secretary', 'coordinator'] as const) {
      const res = await request(app)
        .get(`/api/staff/${ME}`)
        .set('Authorization', `Bearer ${token([role])}`);
      expect(res.status).toBe(403);
    }
  });

  it("GET /staff/:id: a teacher cannot open a colleague's card", async () => {
    const res = await request(app)
      .get(`/api/staff/${COLLEAGUE}`)
      .set('Authorization', `Bearer ${token(['teacher'])}`);
    expect(res.status).toBe(403);
  });

  it('GET /staff/:id rejects an invalid id with 400', async () => {
    const res = await request(app)
      .get('/api/staff/not-an-id')
      .set('Authorization', `Bearer ${token(['management'])}`);
    expect(res.status).toBe(400);
  });

  describe('PATCH /staff/:id', () => {
    const patch = (id: string, body: object, roles?: Parameters<typeof token>[0]) => {
      const r = request(app).patch(`/api/staff/${id}`);
      return (roles ? r.set('Authorization', `Bearer ${token(roles)}`) : r).send(body);
    };

    it('requires a token', async () => {
      expect((await patch(ME, { phone: '0501234567' })).status).toBe(401);
    });

    it('is forbidden for a role without write access (secretary reads I04 only)', async () => {
      for (const role of ['parent', 'secretary', 'coordinator'] as const) {
        expect((await patch(ME, { phone: '0501234567' }, [role])).status).toBe(403);
      }
    });

    it("a teacher cannot edit a colleague's card", async () => {
      expect((await patch(COLLEAGUE, { phone: '0501234567' }, ['teacher'])).status).toBe(403);
    });

    it('a teacher or homeroom teacher cannot send management fields on her own card', async () => {
      for (const body of [
        { roles: ['teacher'] },
        { startDate: '2020-09-01' },
        { status: 'active' },
      ]) {
        expect((await patch(ME, body, ['teacher'])).status).toBe(403);
        expect((await patch(ME, { phone: '0501234567', ...body }, ['homeroom'])).status).toBe(403);
      }
    });

    it('rejects an invalid id and an invalid body with 400', async () => {
      expect((await patch('not-an-id', { phone: '0501234567' }, ['management'])).status).toBe(400);
      const res = await patch(ME, { phone: 'abc' }, ['management']);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('StaffUpdate schema', () => {
    const ok = (b: object) => staffUpdateSchema.safeParse(b).success;

    it('accepts any one valid field', () => {
      expect(ok({ firstName: 'דנה' })).toBe(true);
      expect(ok({ phone: '+972 50-123-4567' })).toBe(true);
      expect(ok({ startDate: '2024-02-29' })).toBe(true);
      expect(ok({ roles: ['teacher', 'homeroom'] })).toBe(true);
      expect(ok({ status: 'disabled' })).toBe(true);
    });

    it('rejects an empty body and invalid values', () => {
      expect(ok({})).toBe(false);
      expect(ok({ firstName: '' })).toBe(false);
      expect(ok({ lastName: 'א'.repeat(51) })).toBe(false);
      expect(ok({ phone: '123' })).toBe(false);
      expect(ok({ phone: '050-123-4567-890-1234' })).toBe(false);
      expect(ok({ startDate: '2023-02-29' })).toBe(false);
      expect(ok({ startDate: '01/09/2024' })).toBe(false);
      expect(ok({ roles: [] })).toBe(false);
      expect(ok({ roles: ['teacher', 'teacher'] })).toBe(false);
      expect(ok({ roles: ['parent'] })).toBe(false);
      expect(ok({ status: 'invited' })).toBe(false);
    });
  });
});
