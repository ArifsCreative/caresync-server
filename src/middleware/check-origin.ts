import type { RequestHandler } from "express";
import { env } from "../config/env.js";
import { AppError } from "../utils/app-error.js";

const readOnlyMethods = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Stops another website from sending changes with a visitor's login cookie.
 * Browsers always add Origin to such requests, and page scripts cannot fake it.
 */
export const checkOrigin: RequestHandler = (req, _res, next) => {
  const { origin } = req.headers;
  if (!readOnlyMethods.has(req.method) && origin && origin !== env.CLIENT_ORIGIN) {
    throw new AppError(403, "This request came from an unknown website.");
  }
  next();
};
