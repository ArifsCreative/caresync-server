import type { RequestHandler } from "express";
import { assertActive, findSessionUser } from "../modules/auth/auth.service.js";
import { SESSION_COOKIE } from "../modules/auth/auth.tokens.js";
import type { UserDocument, UserRole } from "../modules/users/user.model.js";
import { AppError } from "../utils/app-error.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- the way Express lets us extend Request
  namespace Express {
    interface Request {
      /** Set by requireAuth. */
      user?: UserDocument;
    }
  }
}

/** 401 when nobody is logged in, 403 when the account is suspended. */
export const requireAuth: RequestHandler = async (req, _res, next) => {
  const user = await findSessionUser(req.cookies[SESSION_COOKIE]);
  if (!user) throw new AppError(401, "Please log in to continue.");
  assertActive(user);
  req.user = user;
  next();
};

/** 403 when the logged-in person has a different role. Use it after requireAuth. */
export function requireRole(...roles: UserRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) throw new AppError(401, "Please log in to continue.");
    if (!roles.includes(req.user.role)) throw new AppError(403, "Your account does not have access to this.");
    next();
  };
}
