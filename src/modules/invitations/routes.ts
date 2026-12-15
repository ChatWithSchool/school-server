import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { signToken } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { Institution, Invite, User } from '../../models';
import { landingFor, type RoleKey } from '../../permissions';
import { AppError } from '../../utils/AppError';
import { asyncHandler } from '../../utils/asyncHandler';
import { hashToken } from '../../utils/inviteToken';
import { acceptInviteSchema, type AcceptInvite } from './schema';

/**
 * A02 · joining by invite. The screen has no collection of its own: it reads Invite and User
 * from the core (`import { Invite, User } from '../../models'`).
 * Server A: GET /invites/:token. Server B: POST /invites/:token/accept.
 *
 * The person opening the link has no account yet, so these endpoints are public
 * (`security: []` in the contract). The secret token in the link is the permission.
 */
const router = Router();
export const publicRouter = Router();

/** Long enough for any token we create; anything longer is not a real link. */
const MAX_TOKEN_LENGTH = 256;

export type InvitePreviewStatus = 'valid' | 'expired' | 'used';

/**
 * The status the screen needs. A revoked invite shows the same screen as an expired one
 * ("ask the administrator to invite you again"), without saying why.
 */
export function previewStatus(
  invite: { status: string; expiresAt: Date },
  now: Date = new Date(),
): InvitePreviewStatus {
  if (invite.status === 'accepted') return 'used';
  if (invite.status === 'pending' && invite.expiresAt > now) return 'valid';
  return 'expired';
}

function checkToken(token: string | undefined): string {
  if (!token || token.length > MAX_TOKEN_LENGTH) {
    throw new AppError(400, 'VALIDATION_ERROR', 'קישור ההזמנה אינו תקין');
  }
  return token;
}

const BCRYPT_ROUNDS = 10;

const inviteNotValid = () =>
  new AppError(
    409,
    'INVITE_NOT_VALID',
    'קישור ההזמנה פג תוקף או שכבר נעשה בו שימוש. בקשי מהמנהל להזמין אותך שוב',
  );
const accountExists = () =>
  new AppError(
    409,
    'ACCOUNT_EXISTS',
    'כבר קיים חשבון עם האימייל הזה. אפשר להתחבר דרך "יש לי כבר חשבון"',
  );

// GET /api/invites/:token  (A02 · הצטרפות בהזמנה)
// התשובה זהה לסכמה InvitePreview בחוזה (openapi.yaml)
publicRouter.get(
  '/invites/:token',
  asyncHandler(async (req, res) => {
    const token = checkToken(req.params.token);

    const invite = await Invite.findOne({ tokenHash: hashToken(token) }).lean();
    if (!invite) throw new AppError(404, 'NOT_FOUND', 'ההזמנה לא נמצאה');

    const inst = await Institution.findById(invite.institutionId).select('name').lean();
    if (!inst) throw new AppError(404, 'NOT_FOUND', 'ההזמנה לא נמצאה');

    res.json({
      institutionName: inst.name,
      role: invite.role,
      email: invite.email,
      status: previewStatus(invite),
    });
  }),
);

// POST /api/invites/:token/accept  (A02 · יצירת חשבון מהזמנה)
// גוף הבקשה: AcceptInviteRequest. התשובה: LoginResponse, כלומר המשתמשת מחוברת מיד.
// בכוונה (v1-lite): ה-classIds וה-studentIds של ההזמנה לא מוחלים כאן על החשבון החדש.
// הם נשארים שמורים בהזמנה. קישור הורה אוטומטי נדחה, והקישור לילדים נעשה במסך A08.
publicRouter.post(
  '/invites/:token/accept',
  validateBody(acceptInviteSchema),
  asyncHandler(async (req, res) => {
    const token = checkToken(req.params.token);
    const body = req.body as AcceptInvite;
    const now = new Date();

    const invite = await Invite.findOne({ tokenHash: hashToken(token) }).lean();
    if (!invite) throw new AppError(404, 'NOT_FOUND', 'ההזמנה לא נמצאה');
    // expired, revoked or already used: the screen shows "ask the administrator to invite you again"
    if (previewStatus(invite, now) !== 'valid') throw inviteNotValid();

    // An invite never takes over an account that already works: it would let the link set its password.
    // A user created as `invited` (no password yet) is completed instead.
    const existing = await User.findOne({
      institutionId: invite.institutionId,
      email: invite.email,
    }).lean();
    if (existing && existing.status !== 'invited') throw accountExists();

    // One use only: the invite is taken in one atomic step, so two requests at the same time
    // cannot both use it.
    const claimed = await Invite.findOneAndUpdate(
      { _id: invite._id, status: 'pending', expiresAt: { $gt: now } },
      { $set: { status: 'accepted', acceptedAt: now } },
      { new: true },
    ).lean();
    if (!claimed) throw inviteNotValid();

    const passwordHash = await bcrypt.hash(body.password, BCRYPT_ROUNDS);
    const profile = {
      firstName: body.firstName,
      lastName: body.lastName,
      ...(body.phone ? { phone: body.phone } : {}),
      passwordHash,
      status: 'active' as const,
      lastLoginAt: now,
      failedLogins: 0,
    };

    // the account was not created: give the invite back so the link still works
    const releaseInvite = () =>
      Invite.updateOne(
        { _id: invite._id, status: 'accepted', acceptedAt: now },
        { $set: { status: 'pending' }, $unset: { acceptedAt: 1 } },
      );

    let user;
    try {
      user = existing
        ? await User.findOneAndUpdate(
            { _id: existing._id, status: 'invited' },
            { $set: profile, $addToSet: { roles: invite.role } },
            { new: true },
          ).lean()
        : (
            await User.create({
              institutionId: invite.institutionId,
              email: invite.email,
              roles: [invite.role],
              ...profile,
            })
          ).toObject();
    } catch (err) {
      await releaseInvite();
      if ((err as { code?: number }).code === 11000) throw accountExists();
      throw err;
    }
    if (!user) {
      await releaseInvite();
      throw accountExists();
    }

    const roles = user.roles as RoleKey[];
    res.json({
      token: signToken({
        sub: String(user._id),
        institutionId: String(user.institutionId),
        roles,
      }),
      landing: landingFor(roles),
    });
  }),
);

export default router;
