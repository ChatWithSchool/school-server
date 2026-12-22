import crypto from 'node:crypto';
import { Router } from 'express';
import { Types, type FilterQuery } from 'mongoose';
import { z } from 'zod';
import { env } from '../../config/env';
import { authorize } from '../../middleware/authorize';
import { validateBody } from '../../middleware/validate';
import { Institution, Invite, SchoolClass, Student, User } from '../../models';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { paginationSchema, toPage } from '../../utils/pagination';
import { createInviteSchema, type CreateInvite } from './schema';

/**
 * A07 · inviting users and pending invites. The screen has no collection of its own: it reads
 * Invite, User and Role from the core (`import { Invite, User, Role } from '../../models'`).
 * Server A: GET /invites. Server B: POST /invites, POST /invites/:id/resend and
 * DELETE /invites/:id (writes to invites).
 */
const router = Router();

type InviteFilter = FilterQuery<Record<string, unknown>>;

export const INVITE_STATUSES = ['pending', 'accepted', 'revoked', 'expired'] as const;
export type InviteStatus = (typeof INVITE_STATUSES)[number];

export const listInvitesQuerySchema = paginationSchema.extend({
  status: z
    .enum(INVITE_STATUSES, {
      errorMap: () => ({ message: 'סטטוס לא תקין: pending, accepted, revoked או expired' }),
    })
    .optional(),
});

/**
 * A pending invite whose date has passed is expired, even before anything updates it in the
 * database: the list shows it as expired and `status=pending` leaves it out.
 */
export function effectiveStatus(
  invite: { status: string; expiresAt: Date },
  now: Date = new Date(),
): InviteStatus {
  if (invite.status === 'pending' && invite.expiresAt <= now) return 'expired';
  return invite.status as InviteStatus;
}

/** The database filter for a status, by the same rule as effectiveStatus. */
export function statusFilter(
  status: InviteStatus | undefined,
  now: Date = new Date(),
): InviteFilter {
  if (status === 'pending') return { status: 'pending', expiresAt: { $gt: now } };
  if (status === 'expired') {
    return { $or: [{ status: 'expired' }, { status: 'pending', expiresAt: { $lte: now } }] };
  }
  if (status) return { status };
  return {};
}

// GET /api/invites?status=pending&page=1&size=25  (A07 · הזמנות ממתינות)
// התשובה זהה לסכמה InvitePage בחוזה (openapi.yaml). המנהל רואה רק את ההזמנות של המוסד שלו.
router.get(
  '/invites',
  authorize('A07', 'read'),
  asyncHandler(async (req, res) => {
    const { page, size, status } = listInvitesQuerySchema.parse(req.query);
    const now = new Date();
    const filter: InviteFilter = {
      institutionId: req.user!.institutionId,
      ...statusFilter(status, now),
    };
    const [items, total] = await Promise.all([
      Invite.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * size)
        .limit(size)
        .lean(),
      Invite.countDocuments(filter),
    ]);
    const mapped = items.map((inv) => ({
      id: String(inv._id),
      email: inv.email,
      role: inv.role,
      classIds: (inv.classIds ?? []).map(String),
      studentIds: (inv.studentIds ?? []).map(String),
      message: inv.message,
      status: effectiveStatus(inv, now),
      invitedBy: String(inv.invitedBy),
      createdAt: inv.createdAt,
      expiresAt: inv.expiresAt,
    }));
    res.json(toPage(mapped, total, page, size));
  }),
);

/**
 * How long a new invite stays valid. The institution has no setting for it yet: when one is
 * added to Institution, read it here instead.
 */
export const INVITE_EXPIRY_DAYS = 7;
const DAY = 86_400_000;

/** A new secret for the link, and what is stored for it: only the hash, and when it expires. */
function newLink(now: Date) {
  const token = crypto.randomBytes(32).toString('hex');
  return {
    token,
    stored: {
      tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
      expiresAt: new Date(now.getTime() + INVITE_EXPIRY_DAYS * DAY),
    },
  };
}

/** The link in the email opens A02 in the client: /join/:token. */
export function inviteLink(token: string): string {
  const origin = env.CORS_ORIGIN.split(',')[0].trim().replace(/\/$/, '');
  return `${origin}/join/${token}`;
}

/** v1: no real email goes out. The content comes back in the response for the invites log. */
export function inviteMail(to: string, institutionName: string, link: string, message?: string) {
  const lines = [
    `הוזמנת להצטרף למערכת של ${institutionName}.`,
    ...(message ? ['', message] : []),
    '',
    `לחצי על הקישור כדי להגדיר את החשבון: ${link}`,
    `הקישור תקף ל-${INVITE_EXPIRY_DAYS} ימים ולשימוש אחד בלבד.`,
  ];
  return {
    to,
    subject: `הזמנה להצטרף ל${institutionName}`,
    body: lines.join('\n'),
    sentAt: new Date().toISOString(),
  };
}

/** Classes and children must exist and belong to the manager's institution. */
async function checkLinks(institutionId: string, body: CreateInvite): Promise<void> {
  const [classes, students] = await Promise.all([
    body.classIds.length
      ? SchoolClass.countDocuments({ _id: { $in: body.classIds }, institutionId })
      : 0,
    body.studentIds.length
      ? Student.countDocuments({ _id: { $in: body.studentIds }, institutionId })
      : 0,
  ]);
  const details = [];
  if (classes !== new Set(body.classIds).size) {
    details.push({ field: 'classIds', message: 'חלק מהכיתות לא נמצאו במוסד' });
  }
  if (students !== new Set(body.studentIds).size) {
    details.push({ field: 'studentIds', message: 'חלק מהילדים לא נמצאו במוסד' });
  }
  if (details.length) {
    throw new AppError(400, 'VALIDATION_ERROR', 'הנתונים שנשלחו אינם תקינים', details);
  }
}

// POST /api/invites  (A07 · הזמנה חדשה)
// גוף הבקשה: InviteInput. התשובה (201): InviteSendResult, עם תוכן המייל ליומן ההזמנות.
router.post(
  '/invites',
  authorize('A07', 'write'),
  validateBody(createInviteSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as CreateInvite;
    const institutionId = req.user!.institutionId;
    const now = new Date();

    await checkLinks(institutionId, body);

    if (await User.exists({ institutionId, email: body.email })) {
      throw new AppError(409, 'ACCOUNT_EXISTS', 'כבר קיים חשבון עם האימייל הזה במוסד');
    }
    // A pending invite past its date no longer counts: mark it expired so a new one can be sent.
    await Invite.updateMany(
      { institutionId, email: body.email, status: 'pending', expiresAt: { $lte: now } },
      { $set: { status: 'expired' } },
    );
    if (await Invite.exists({ institutionId, email: body.email, status: 'pending' })) {
      throw new AppError(409, 'DUPLICATE', 'כבר יש הזמנה ממתינה לכתובת הזו');
    }

    const inst = await Institution.findById(institutionId).select('name').lean();
    if (!inst) throw new AppError(404, 'NOT_FOUND', 'המוסד לא נמצא');

    // The token goes out only in the link; only its hash is stored.
    const { token, stored } = newLink(now);
    // a second request at the same moment hits the unique index: 409 DUPLICATE
    const created = await Invite.create({
      institutionId,
      email: body.email,
      role: body.role,
      classIds: body.classIds,
      studentIds: body.studentIds,
      message: body.message,
      ...stored,
      status: 'pending',
      invitedBy: req.user!.id,
    });

    res.status(201).json({
      id: String(created._id),
      mail: inviteMail(body.email, inst.name, inviteLink(token), body.message),
    });
  }),
);

// POST /api/invites/:id/resend  (A07 · שליחה חוזרת)
// אין גוף לבקשה. התשובה (200): InviteSendResult. נוצר קישור חדש, התוקף מתחדש, והקישור הקודם נפסל.
router.post(
  '/invites/:id/resend',
  authorize('A07', 'write'),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה הזמנה לא תקין');

    const institutionId = req.user!.institutionId;
    const now = new Date();
    const [exists, inst] = await Promise.all([
      Invite.exists({ _id: id, institutionId }),
      Institution.findById(institutionId).select('name').lean(),
    ]);
    if (!exists) throw new AppError(404, 'NOT_FOUND', 'ההזמנה לא נמצאה');
    if (!inst) throw new AppError(404, 'NOT_FOUND', 'המוסד לא נמצא');

    // The check and the update are one step, so an invite that was accepted or cancelled a moment
    // ago does not get a new link. Replacing the hash is what makes the old link stop working.
    const { token, stored } = newLink(now);
    const invite = await Invite.findOneAndUpdate(
      { _id: id, institutionId, ...statusFilter('pending', now) },
      { $set: stored },
      { new: true },
    ).lean();
    if (!invite) {
      throw new AppError(409, 'CONFLICT', 'ההזמנה כבר לא ממתינה ואי אפשר לשלוח אותה שוב');
    }

    res.json({
      id: String(invite._id),
      mail: inviteMail(invite.email, inst.name, inviteLink(token), invite.message ?? undefined),
    });
  }),
);

// DELETE /api/invites/:id  (A07 · ביטול הזמנה)
// ההזמנה לא נמחקת: היא מסומנת revoked, והקישור נפסל מיד (A02 מציג "בקשי מהמנהל להזמין שוב").
router.delete(
  '/invites/:id',
  authorize('A07', 'write'),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) throw new AppError(400, 'BAD_ID', 'מזהה הזמנה לא תקין');

    const invite = await Invite.findOne({ _id: id, institutionId: req.user!.institutionId })
      .select('status')
      .lean();
    if (!invite) throw new AppError(404, 'NOT_FOUND', 'ההזמנה לא נמצאה');
    if (invite.status === 'accepted') {
      throw new AppError(409, 'CONFLICT', 'ההזמנה כבר נוצלה ואי אפשר לבטל אותה');
    }
    if (invite.status === 'pending') {
      // only if still pending, so an invite accepted a moment ago is not revoked
      const revoked = await Invite.updateOne(
        { _id: id, status: 'pending' },
        { $set: { status: 'revoked' } },
      );
      if (revoked.modifiedCount === 0) {
        throw new AppError(409, 'CONFLICT', 'ההזמנה כבר נוצלה ואי אפשר לבטל אותה');
      }
    }
    // already revoked or expired: nothing to do, the link already does not work
    res.status(204).end();
  }),
);

export default router;
