import bcrypt from 'bcryptjs';
import mongoose, { Types } from 'mongoose';
import request from 'supertest';
import { createApp } from '../../app';
import { connectDb, disconnectDb } from '../../db/connect';
import { Institution, Invite, User } from '../../models';
import type { RoleKey } from '../../permissions';
import { hashToken } from '../../utils/inviteToken';

// Integration test: runs only when MONGODB_URI_TEST is set (a local MongoDB or the CI service).
const base = process.env.MONGODB_URI_TEST;
const describeDb = base ? describe : describe.skip;

/** Its own database, so it can drop it while other database tests run in parallel. */
function ownDatabase(uri: string): string {
  const url = new URL(uri);
  url.pathname = `${url.pathname.replace(/\/$/, '') || '/school_test'}_a02_accept`;
  return url.toString();
}

const DAY = 86_400_000;
const FORM = { firstName: 'דנה', lastName: 'כהן', phone: '050-1234567', password: 'Secret123' };

describeDb('POST /api/invites/:token/accept (with a database)', () => {
  jest.setTimeout(60_000);
  const app = createApp();
  let instId: Types.ObjectId;
  const invitedBy = new Types.ObjectId();
  let n = 0;

  /** A new invite with its own token, so every test starts clean. */
  const invite = async (
    status = 'pending',
    days = 7,
    role: RoleKey = 'teacher',
    email = `user${++n}@school.example`,
  ) => {
    const token = `token-${n}-${Date.now()}`;
    const doc = await Invite.create({
      institutionId: instId,
      email,
      role,
      status,
      tokenHash: hashToken(token),
      invitedBy,
      expiresAt: new Date(Date.now() + days * DAY),
    });
    return { token, email, id: doc._id };
  };
  const accept = (token: string, body: object = FORM) =>
    request(app).post(`/api/invites/${token}/accept`).send(body);

  beforeAll(async () => {
    await connectDb(ownDatabase(base!));
    await mongoose.connection.dropDatabase();
    await User.syncIndexes();
    await Invite.syncIndexes();
    instId = (await Institution.create({ name: 'תיכון הדוגמה' }))._id;
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  it('creates an active account, uses the invite and signs the user in', async () => {
    const inv = await invite('pending', 7, 'teacher');
    const res = await accept(inv.token);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ token: expect.any(String), landing: 'T06' });

    const user = await User.findOne({ email: inv.email }).select('+passwordHash').lean();
    expect(user).toMatchObject({
      firstName: 'דנה',
      lastName: 'כהן',
      phone: '050-1234567',
      roles: ['teacher'],
      status: 'active',
    });
    expect(String(user!.institutionId)).toBe(String(instId));
    expect(user!.passwordHash).not.toBe(FORM.password);
    expect(await bcrypt.compare(FORM.password, user!.passwordHash)).toBe(true);

    const used = await Invite.findById(inv.id).lean();
    expect(used!.status).toBe('accepted');
    expect(used!.acceptedAt).toBeInstanceOf(Date);

    // the returned token works, and the new password signs in
    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${res.body.token}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(inv.email);
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: inv.email, password: FORM.password });
    expect(login.status).toBe(200);
  });

  it('sends each role to its own home screen', async () => {
    const parent = await invite('pending', 7, 'parent');
    expect((await accept(parent.token)).body.landing).toBe('S03');
    const manager = await invite('pending', 7, 'management');
    expect((await accept(manager.token)).body.landing).toBe('X03');
  });

  it('works only once: the second use gets 409 INVITE_NOT_VALID', async () => {
    const inv = await invite();
    expect((await accept(inv.token)).status).toBe(200);
    const again = await accept(inv.token, { ...FORM, password: 'Other1234' });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('INVITE_NOT_VALID');
    expect(await User.countDocuments({ email: inv.email })).toBe(1);
  });

  it('lets only one of two requests at the same time use the invite', async () => {
    const inv = await invite();
    const results = await Promise.all([accept(inv.token), accept(inv.token)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await User.countDocuments({ email: inv.email })).toBe(1);
  });

  it.each([
    ['expired', 'expired', -2],
    ['pending past its date', 'pending', -1],
    ['revoked', 'revoked', 3],
  ])('rejects an invite that is %s with 409, and creates no account', async (_c, status, days) => {
    const inv = await invite(status, days);
    const res = await accept(inv.token);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVITE_NOT_VALID');
    expect(res.body.error.message).toContain('בקשי מהמנהל להזמין אותך שוב');
    expect(await User.countDocuments({ email: inv.email })).toBe(0);
  });

  it('returns 404 for an unknown token', async () => {
    const res = await accept('no-such-token');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('blocks a weak password and keeps the invite usable', async () => {
    const inv = await invite();
    const weak = await accept(inv.token, { ...FORM, password: 'short1' });
    expect(weak.status).toBe(400);
    expect(weak.body.error.details[0]).toEqual({
      field: 'password',
      message: 'הסיסמה צריכה להכיל לפחות 8 תווים',
    });
    expect((await Invite.findById(inv.id).lean())!.status).toBe('pending');
    expect((await accept(inv.token)).status).toBe(200);
  });

  it('never takes over an existing account: 409 ACCOUNT_EXISTS, invite stays pending', async () => {
    const email = 'existing@school.example';
    await User.create({
      institutionId: instId,
      email,
      passwordHash: await bcrypt.hash('Original1', 4),
      firstName: 'קיימת',
      lastName: 'כבר',
      roles: ['secretary'],
      status: 'active',
    });
    const inv = await invite('pending', 7, 'teacher', email);
    const res = await accept(inv.token);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ACCOUNT_EXISTS');
    const user = await User.findOne({ email }).select('+passwordHash').lean();
    expect(await bcrypt.compare('Original1', user!.passwordHash)).toBe(true);
    expect(user!.roles).toEqual(['secretary']);
    expect((await Invite.findById(inv.id).lean())!.status).toBe('pending');
  });

  it('completes a user that was created as invited, keeping the same account', async () => {
    const email = 'waiting@school.example';
    const waiting = await User.create({
      institutionId: instId,
      email,
      passwordHash: 'not-set',
      firstName: 'זמני',
      lastName: 'זמני',
      roles: [],
      status: 'invited',
    });
    const inv = await invite('pending', 7, 'homeroom', email);
    const res = await accept(inv.token);
    expect(res.status).toBe(200);
    const user = await User.findById(waiting._id).lean();
    expect(user).toMatchObject({ firstName: 'דנה', status: 'active', roles: ['homeroom'] });
    expect(await User.countDocuments({ email })).toBe(1);
  });
});
