import type { NextFunction, Request, Response } from 'express';
import { levelFor, type Level } from '../permissions';
import { AppError } from '../utils/AppError';

const ORDER: Record<Level, number> = { read: 1, scoped: 2, full: 3 };

/**
 * Checks the permission matrix for a screen.
 *  - read: any level allows it.
 *  - write: a read-only level is rejected.
 * When the level is `scoped`, the handler must limit the data to the user's own classes, subjects or
 * children: use `req.accessLevel` and `services/scope.ts`.
 */
export function authorize(screenId: string, action: 'read' | 'write' = 'read') {
  return authorizeAny([screenId], action);
}

/**
 * Like `authorize`, for a route that several screens share (e.g. GET /teachers for I06 and T02):
 * access to at least one of the screens is enough, and the strongest level among them counts.
 * Only the lead team uses it. A student route belongs to one screen and uses `authorize`.
 */
export function authorizeAny(screenIds: string[], action: 'read' | 'write' = 'read') {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) return next(new AppError(401, 'UNAUTHENTICATED', 'נדרשת התחברות'));
    let level: Level | null = null;
    for (const id of screenIds) {
      const l = levelFor(req.user.roles, id);
      if (l && (!level || ORDER[l] > ORDER[level])) level = l;
    }
    if (!level) return next(new AppError(403, 'FORBIDDEN', 'אין הרשאה לפעולה זו'));
    if (action === 'write' && level === 'read') {
      return next(new AppError(403, 'READ_ONLY', 'יש הרשאת צפייה בלבד'));
    }
    req.accessLevel = level;
    next();
  };
}
