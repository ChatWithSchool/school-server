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

    it('returns the student with guardians for management', async () => {
        jest.spyOn(Student, 'findOne').mockReturnValue({
            lean: jest.fn().mockResolvedValue({
                _id: '64b000000000000000000003',
                firstName: 'Dana',
                lastName: 'Cohen',
                nationalId: '123456782',
                classId: '64b000000000000000000004',
                status: 'active',
                guardians: [
                    {
                        name: 'Ronit Cohen',
                        relation: 'mother',
                        email: 'ronit@example.com',
                        userId: '64b000000000000000000005',
                    },
                ],
            }),
        } as never);

        const res = await request(app)
            .get(url)
            .set('Authorization', `Bearer ${tokenFor(['management'])}`);

        expect(res.status).toBe(200);
        expect(res.body.id).toBe('64b000000000000000000003');
        expect(res.body.guardians).toHaveLength(1);
        expect(res.body.guardians[0].email).toBe('ronit@example.com');
        expect(res.body.guardians[0].userId).toBe('64b000000000000000000005');
    });

    describe('DELETE /api/students/:id/guardians/:gid for A08', () => {
        const url =
            '/api/students/64b000000000000000000003/guardians/64b000000000000000000005';

        afterEach(() => {
            jest.restoreAllMocks();
        });

        // מדמה תלמיד קיים, ללא קריאה אמיתית למסד
        const mockStudent = () =>
            jest.spyOn(Student, 'findOne').mockReturnValue({
                lean: jest.fn().mockResolvedValue({
                    _id: '64b000000000000000000003',
                    classId: '64b000000000000000000004',
                }),
            } as never);

        it('requires a token', async () => {
            const res = await request(app).delete(url);
            expect(res.status).toBe(401);
        });

        it('forbids parent access', async () => {
            const res = await request(app)
                .delete(url)
                .set('Authorization', `Bearer ${tokenFor(['parent'])}`);
            expect(res.status).toBe(403);
        });

        it('forbids teacher access', async () => {
            const res = await request(app)
                .delete(url)
                .set('Authorization', `Bearer ${tokenFor(['teacher'])}`);
            expect(res.status).toBe(403);
        });

        it('returns 400 for a malformed gid', async () => {
            const res = await request(app)
                .delete('/api/students/64b000000000000000000003/guardians/abc')
                .set('Authorization', `Bearer ${tokenFor(['management'])}`);
            expect(res.status).toBe(400);
        });

        it('returns 404 when the student does not exist', async () => {
            jest.spyOn(Student, 'findOne').mockReturnValue({
                lean: jest.fn().mockResolvedValue(null),
            } as never);

            const res = await request(app)
                .delete(url)
                .set('Authorization', `Bearer ${tokenFor(['management'])}`);
            expect(res.status).toBe(404);
        });

        it('returns 404 when the guardian is not linked', async () => {
            mockStudent();
            jest
                .spyOn(Student, 'updateOne')
                .mockResolvedValue({ matchedCount: 0, modifiedCount: 0 } as never);

            const res = await request(app)
                .delete(url)
                .set('Authorization', `Bearer ${tokenFor(['management'])}`);
            expect(res.status).toBe(404);
        });

        it('returns 204 when the guardian is removed', async () => {
            mockStudent();
            jest
                .spyOn(Student, 'updateOne')
                .mockResolvedValue({ matchedCount: 1, modifiedCount: 1 } as never);

            const res = await request(app)
                .delete(url)
                .set('Authorization', `Bearer ${tokenFor(['secretary'])}`);
            expect(res.status).toBe(204);
        });
    });


});
