import type { RequestHandler } from "express";
import { connectDatabase } from "../config/database.js";
import { AppError } from "../utils/app-error.js";

/** Makes sure the database is ready before a route uses it. */
export const requireDatabase: RequestHandler = async (_req, _res, next) => {
  try {
    await connectDatabase();
  } catch {
    throw new AppError(503, "The service is busy right now. Please try again in a minute.");
  }
  next();
};
