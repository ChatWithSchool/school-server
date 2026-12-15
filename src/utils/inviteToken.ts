import crypto from 'node:crypto';

/**
 * The hash of an invite token, as stored in Invite.tokenHash. Creating an invite (A07) and opening
 * it (A02) must use the same hash, so both modules import it from here.
 */
export const hashToken = (token: string): string =>
  crypto.createHash('sha256').update(token).digest('hex');
