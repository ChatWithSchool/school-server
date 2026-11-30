
import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';
import type { RoleKey } from '../../permissions';
import { Student } from '../../models';

const app = createApp();

const tokenFor = (roles: RoleKey[]) =>
    signToken({
        sub: '64b000000000000000000001',
        institutionId: '64b000000000000000000002',
        roles,
    });

describe('GET /api/students/:id for A08', () => {
    const url = '/api/students/64b000000000000000000003';

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('requires a token', async () => {
        const res = await request(app).get(url);

        expect(res.status).toBe(401);
        expect(res.body.error.code).toBe('UNAUTHENTICATED');
    });

    it('allows management access', async () => {
        jest.spyOn(Student, 'findOne').mockReturnValue({
            lean: jest.fn().mockResolvedValue(null),
        } as never);

        const res = await request(app)
            .get(url)
            .set('Authorization', `Bearer ${tokenFor(['management'])}`);

        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it('allows secretary access', async () => {
        jest.spyOn(Student, 'findOne').mockReturnValue({
            lean: jest.fn().mockResolvedValue(null),
        } as never);

        const res = await request(app)
            .get(url)
            .set('Authorization', `Bearer ${tokenFor(['secretary'])}`);

        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it('forbids parent access', async () => {
        const res = await request(app)
            .get(url)
            .set('Authorization', `Bearer ${tokenFor(['parent'])}`);

        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('forbids teacher access', async () => {
        const res = await request(app)
            .get(url)
            .set('Authorization', `Bearer ${tokenFor(['teacher'])}`);

        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('FORBIDDEN');
    });
});
