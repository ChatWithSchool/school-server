import type { NextFunction, Request, Response } from 'express';
import type { RoleKey } from '../permissions';
import { AppError } from '../utils/AppError';
import { authorize, authorizeAny } from './authorize';

type Mw = (req: Request, res: Response, next: NextFunction) => void;

/** Runs a middleware and returns what it passed to next(), plus the level it set. */
function run(mw: Mw, roles?: RoleKey[]) {
  const req = { user: roles ? { roles } : undefined } as unknown as Request;
  let passed: unknown = 'not called';
  mw(req, {} as Response, (err?: unknown) => {
    passed = err;
  });
  return { err: passed as AppError | undefined, level: req.accessLevel };
}

describe('authorizeAny', () => {
  it('lets a coordinator through on I06 or T02 although she has no I04', () => {
    expect(run(authorize('I04'), ['coordinator']).err?.status).toBe(403);
    const r = run(authorizeAny(['I04', 'I06', 'T02']), ['coordinator']);
    expect(r.err).toBeUndefined();
    expect(r.level).toBe('full');
  });

  it('takes the strongest level among the screens', () => {
    // a secretary reads I04 and has nothing on I06
    expect(run(authorizeAny(['I06', 'I04']), ['secretary']).level).toBe('read');
    expect(run(authorizeAny(['I04', 'I06']), ['management']).level).toBe('full');
  });

  it('rejects when no screen gives access, and needs a signed-in user', () => {
    expect(run(authorizeAny(['I06', 'T02']), ['parent']).err?.code).toBe('FORBIDDEN');
    expect(run(authorizeAny(['I06', 'T02'])).err?.status).toBe(401);
  });

  it('rejects a write with only read access', () => {
    expect(run(authorizeAny(['I04'], 'write'), ['secretary']).err?.code).toBe('READ_ONLY');
  });
});
