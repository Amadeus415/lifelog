import type { NextFunction, Request, Response } from 'express';
import { HttpError } from './error.js';

/**
 * There is no login, so any page open in the same browser could otherwise change the catalogue.
 * Browsers name the page's site in Origin on every write; tools like curl send none and are let through.
 */
export function sameSiteWrites(req: Request, _res: Response, next: NextFunction): void {
  const origin = req.get('origin');
  if (origin && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const host = req.get('x-forwarded-host')?.split(',')[0]?.trim() || req.get('host');
    if (!URL.canParse(origin) || new URL(origin).host !== host) {
      throw new HttpError(403, 'FORBIDDEN', 'Changes can only be made from Lifelog itself');
    }
  }
  next();
}
