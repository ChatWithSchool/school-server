import mongoose, { Types } from 'mongoose';
import request from 'supertest';
import { createApp } from '../../app';
import { connectDb, disconnectDb } from '../../db/connect';
import { signToken } from '../../middleware/auth';
import { Institution, Invite, SchoolClass, Student, User } from '../../models';
import { INVITE_EXPIRY_DAYS } from './routes';

// Integration test: runs only when MONGODB_URI_TEST is set (a local MongoDB or the CI service).
const base = process.env.MONGODB_URI_TEST;
const describeDb = base ? describe : describe.skip;

/** Its own database, so it can drop it while other database tests run in parallel. */
function ownDatabase(uri: string): string {
  const url = new URL(uri);
  url.pathname = `${url.pathname.replace(/\/$/, '') || '/school_test'}_a07_write`;
  return url.toString();
}

const DAY = 86_400_000;

describeDb('POST, resend and DELETE /api/invites (with a database)', () => {
  jest.setTimeout(60_000);
  const app = createApp();
  const managerId = new Types.ObjectId();
  let instId: Types.ObjectId;
  let classId: string;
  let studentId: string;
  let otherStudentId: string;
  let auth = '';
  let n = 0;
  const email = () => `new${++n}@school.example`;

  const create = (body: object) =>
    request(app).post('/api/invites').set('Authorization', auth).send(body);
  const cancel = (id: string) =>
    request(app).delete(`/api/invites/${id}`).set('Authorization', auth);
  const resend = (id: string) =>
    request(app).post(`/api/invites/${id}/resend`).set('Authorization', auth);
  const tokenOf = (mailBody: string) => /\/join\/([0-9a-f]{64})/.exec(mailBody)![1];

  beforeAll(async () => {
    await connectDb(ownDatabase(base!));
    await mongoose.connection.dropDatabase();
    await Invite.syncIndexes();
    instId = (await Institution.create({ name: 'תיכון הדוגמה' }))._id;
    const otherInst = (await Institution.create({ name: 'מוסד אחר' }))._id;
    auth = `Bearer ${signToken({ sub: String(managerId), institutionId: String(instId), roles: ['management'] })}`;
    const yearId = new Types.ObjectId();
    classId = String(
      (await SchoolClass.create({ institutionId: instId, yearId, name: 'ז1', grade: 'ז' }))._id,
    );
    const student = (inst: Types.ObjectId, nationalId: string) =>
      Student.create({ institutionId: inst, firstName: 'נועה', lastName: 'לוי', nationalId });
    studentId = String((await student(instId, '000000018'))._id);
    otherStudentId = String((await student(otherInst, '000000026'))._id);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  it('creates a pending invite and returns the email with a working link', async () => {
    const to = email();
    const res = await create({
      email: to,
      role: 'teacher',
      classIds: [classId],
      message: 'ברוכה הבאה',
    });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      mail: {
        to,
        subject: 'הזמנה להצטרף לתיכון הדוגמה',
        body: expect.any(String),
        sentAt: expect.any(String),
      },
    });
    expect(res.body.mail.body).toContain('ברוכה הבאה');

    const saved = await Invite.findById(res.body.id).select('+tokenHash').lean();
    expect(saved).toMatchObject({ email: to, role: 'teacher', status: 'pending' });
    expect(String(saved!.invitedBy)).toBe(String(managerId));
    expect(saved!.classIds.map(String)).toEqual([classId]);
    const days = (saved!.expiresAt.getTime() - Date.now()) / DAY;
    expect(days).toBeGreaterThan(INVITE_EXPIRY_DAYS - 0.01);
    expect(days).toBeLessThanOrEqual(INVITE_EXPIRY_DAYS);

    // the link in the email opens the invite in A02, and only its hash was stored
    const token = tokenOf(res.body.mail.body);
    expect(saved!.tokenHash).not.toContain(token);
    const preview = await request(app).get(`/api/invites/${token}`);
    expect(preview.body).toMatchObject({ email: to, status: 'valid' });
  });

  it('blocks a second invite to an email with an active invite: 409 DUPLICATE', async () => {
    const to = email();
    expect((await create({ email: to, role: 'teacher' })).status).toBe(201);
    const again = await create({ email: to.toUpperCase(), role: 'secretary' });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('DUPLICATE');
    expect(await Invite.countDocuments({ email: to })).toBe(1);
  });

  it('allows a new invite when the old one has passed its date, and marks it expired', async () => {
    const to = email();
    const old = await Invite.create({
      institutionId: instId,
      email: to,
      role: 'teacher',
      tokenHash: `old-${to}`,
      invitedBy: managerId,
      expiresAt: new Date(Date.now() - DAY),
    });
    expect((await create({ email: to, role: 'teacher' })).status).toBe(201);
    expect((await Invite.findById(old._id).lean())!.status).toBe('expired');
  });

  it('blocks an invite to someone who already has an account: 409 ACCOUNT_EXISTS', async () => {
    const to = email();
    await User.create({
      institutionId: instId,
      email: to,
      passwordHash: 'x',
      firstName: 'א',
      lastName: 'ב',
    });
    const res = await create({ email: to, role: 'teacher' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ACCOUNT_EXISTS');
  });

  it('links a parent to a child of the institution, and rejects a child of another one', async () => {
    expect((await create({ email: email(), role: 'parent', studentIds: [studentId] })).status).toBe(
      201,
    );
    const res = await create({ email: email(), role: 'parent', studentIds: [otherStudentId] });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([
      { field: 'studentIds', message: 'חלק מהילדים לא נמצאו במוסד' },
    ]);
  });

  it('rejects a class that is not in the institution', async () => {
    const res = await create({
      email: email(),
      role: 'teacher',
      classIds: [String(new Types.ObjectId())],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('classIds');
  });

  it('resends a pending invite: a new link, a new expiry, and the old link stops working', async () => {
    const to = email();
    const created = await create({ email: to, role: 'teacher', message: 'ברוכה הבאה' });
    await Invite.updateOne(
      { _id: created.body.id },
      { $set: { expiresAt: new Date(Date.now() + DAY) } },
    );

    const res = await resend(created.body.id);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: created.body.id,
      mail: {
        to,
        subject: 'הזמנה להצטרף לתיכון הדוגמה',
        body: expect.stringContaining('ברוכה הבאה'),
        sentAt: expect.any(String),
      },
    });

    // the same invite, valid again for the full period
    expect(await Invite.countDocuments({ email: to })).toBe(1);
    const saved = (await Invite.findById(created.body.id).lean())!;
    expect(saved.status).toBe('pending');
    expect((saved.expiresAt.getTime() - Date.now()) / DAY).toBeGreaterThan(
      INVITE_EXPIRY_DAYS - 0.01,
    );

    const oldLink = await request(app).get(`/api/invites/${tokenOf(created.body.mail.body)}`);
    expect(oldLink.status).toBe(404);
    const newLink = await request(app).get(`/api/invites/${tokenOf(res.body.mail.body)}`);
    expect(newLink.body).toMatchObject({ email: to, status: 'valid' });
  });

  it.each([
    ['accepted', DAY],
    ['revoked', DAY],
    ['expired', -DAY],
    ['pending', -DAY], // past its date: counts as expired
  ])(
    'does not resend an invite that is %s (expires in %d ms): 409 CONFLICT',
    async (status, ms) => {
      const invite = await Invite.create({
        institutionId: instId,
        email: email(),
        role: 'teacher',
        status,
        tokenHash: `resend-${n}`,
        invitedBy: managerId,
        expiresAt: new Date(Date.now() + ms),
      });
      const res = await resend(String(invite._id));
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('CONFLICT');
      const saved = await Invite.findById(invite._id).select('+tokenHash').lean();
      expect(saved).toMatchObject({ status, tokenHash: `resend-${n}` });
    },
  );

  it('does not resend an unknown invite or one from another institution: 404', async () => {
    expect((await resend(String(new Types.ObjectId()))).status).toBe(404);
    const foreign = await Invite.create({
      institutionId: new Types.ObjectId(),
      email: email(),
      role: 'teacher',
      tokenHash: `foreign-resend-${n}`,
      invitedBy: managerId,
      expiresAt: new Date(Date.now() + DAY),
    });
    expect((await resend(String(foreign._id))).status).toBe(404);
    const saved = await Invite.findById(foreign._id).select('+tokenHash').lean();
    expect(saved!.tokenHash).toBe(`foreign-resend-${n}`);
  });

  it('cancels a pending invite: 204, revoked, and the link stops working at once', async () => {
    const to = email();
    const created = await create({ email: to, role: 'teacher' });
    const res = await cancel(created.body.id);
    expect(res.status).toBe(204);
    expect((await Invite.findById(created.body.id).lean())!.status).toBe('revoked');
    const preview = await request(app).get(`/api/invites/${tokenOf(created.body.mail.body)}`);
    expect(preview.body.status).toBe('expired');
    // cancelling again changes nothing, and the email can be invited again
    expect((await cancel(created.body.id)).status).toBe(204);
    expect((await create({ email: to, role: 'teacher' })).status).toBe(201);
  });

  it('does not cancel an invite that was already used: 409 CONFLICT', async () => {
    const used = await Invite.create({
      institutionId: instId,
      email: email(),
      role: 'teacher',
      status: 'accepted',
      tokenHash: `used-${n}`,
      invitedBy: managerId,
      expiresAt: new Date(Date.now() + DAY),
    });
    const res = await cancel(String(used._id));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect((await Invite.findById(used._id).lean())!.status).toBe('accepted');
  });

  it('returns 404 for an unknown invite or one from another institution', async () => {
    expect((await cancel(String(new Types.ObjectId()))).status).toBe(404);
    const foreign = await Invite.create({
      institutionId: new Types.ObjectId(),
      email: email(),
      role: 'teacher',
      tokenHash: `foreign-${n}`,
      invitedBy: managerId,
      expiresAt: new Date(Date.now() + DAY),
    });
    const res = await cancel(String(foreign._id));
    expect(res.status).toBe(404);
    expect((await Invite.findById(foreign._id).lean())!.status).toBe('pending');
  });
});
