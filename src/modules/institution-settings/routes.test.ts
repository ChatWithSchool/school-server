$test = @'
import request from 'supertest';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';
import type { RoleKey } from '../../permissions';

const app = createApp();
const tokenFor = (roles: RoleKey[]) =>
  signToken({ sub: '64b000000000000000000001', institutionId: '64b000000000000000000002', roles });

describe('GET /api/institutions/:id (no database needed)', () => {
  const url = '/api/institutions/64b000000000000000000002';

  it('requires a token', async () => {
    const res = await request(app).get(url);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('is forbidden for a role without access to I03', async () => {
    const res = await request(app)
      .get(url)
      .set('Authorization', `Bearer ${tokenFor(['secretary'])}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});

describe('PUT /api/institutions/:id (no database needed)', () => {
  const url = '/api/institutions/64b000000000000000000002';
  const validBody = { name: 'בית ספר לדוגמה' };
  const writer: RoleKey[] = ['management'];

  it('requires a token', async () => {
    const res = await request(app).put(url).send(validBody);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('is forbidden for a role without write access to I03', async () => {
    const res = await request(app)
      .put(url)
      .set('Authorization', `Bearer ${tokenFor(['secretary'])}`)
      .send(validBody);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('returns 400 for an invalid id', async () => {
    const res = await request(app)
      .put('/api/institutions/not-an-id')
      .set('Authorization', `Bearer ${tokenFor(writer)}`)
      .send(validBody);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_ID');
  });

  it('returns 404 for an institution that is not the user institution', async () => {
    const res = await request(app)
      .put('/api/institutions/64b0000000000000000000ff')
      .set('Authorization', `Bearer ${tokenFor(writer)}`)
      .send(validBody);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('returns 400 when name is missing', async () => {
    const res = await request(app)
      .put(url)
      .set('Authorization', `Bearer ${tokenFor(writer)}`)
      .send({ address: 'רחוב הרצל 1' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 400 when name is too short', async () => {
    const res = await request(app)
      .put(url)
      .set('Authorization', `Bearer ${tokenFor(writer)}`)
      .send({ name: 'א' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 400 for an invalid phone', async () => {
    const res = await request(app)
      .put(url)
      .set('Authorization', `Bearer ${tokenFor(writer)}`)
      .send({ name: 'בית ספר לדוגמה', phone: 'abc' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 400 for an invalid email', async () => {
    const res = await request(app)
      .put(url)
      .set('Authorization', `Bearer ${tokenFor(writer)}`)
      .send({ name: 'בית ספר לדוגמה', contactEmail: 'not-an-email' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
'@
[System.IO.File]:: WriteAllText((Join - Path(Get - Location) 'src\modules\institution-settings\routes.test.ts'), $test, (New - Object System.Text.UTF8Encoding $false))