
import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';
import type { RoleKey } from '../../permissions';

const app = createApp();
const tokenFor = (roles: RoleKey[]) =>
    signToken({ sub: '64b000000000000000000001', institutionId: '64b000000000000000000002', roles });

describe('POST /api/terms (no database needed)', () => {
    const url = '/api/terms';
    const validBody = { name: 'מחצית א', startDate: '2026-09-01', endDate: '2027-01-31' };
    const writer: RoleKey[] = ['management'];

    const post = (body: unknown) =>
        request(app).post(url).set('Authorization', `Bearer ${tokenFor(writer)}`).send(body as object);

    it('requires a token', async () => {
        const res = await request(app).post(url).send(validBody);
        expect(res.status).toBe(401);
        expect(res.body.error.code).toBe('UNAUTHENTICATED');
    });

    it('is forbidden for a role without write access to I03', async () => {
        const res = await request(app)
            .post(url)
            .set('Authorization', `Bearer ${tokenFor(['secretary'])}`)
            .send(validBody);
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('returns 400 when name is missing', async () => {
        const res = await post({ startDate: validBody.startDate, endDate: validBody.endDate });
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('returns 400 when name is too long', async () => {
        const res = await post({ ...validBody, name: 'א'.repeat(61) });
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for a date in the wrong format', async () => {
        const res = await post({ ...validBody, startDate: '01/09/2026' });
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for a day that does not exist', async () => {
        const res = await post({ ...validBody, endDate: '2027-02-30' });
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('returns 400 when the end date is not after the start date', async () => {
        const res = await post({ ...validBody, startDate: '2027-01-31', endDate: '2026-09-01' });
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });
});
