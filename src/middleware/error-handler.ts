import type { ErrorRequestHandler, RequestHandler } from "express";
import mongoose from "mongoose";
import { ZodError } from "zod";
import { explainConnectionError } from "../config/database.js";
import { AppError } from "../utils/app-error.js";

interface ErrorBody {
  success: false;
  message: string;
  errors?: { field: string; message: string }[];
}

/** True when the database could not be reached, for example because the connection dropped. */
function isDatabaseOffline(error: unknown): boolean {
  return (
    error instanceof mongoose.Error.MongooseServerSelectionError ||
    error instanceof mongoose.mongo.MongoServerSelectionError ||
    error instanceof mongoose.mongo.MongoNetworkError ||
    error instanceof mongoose.mongo.MongoNotConnectedError ||
    error instanceof mongoose.mongo.MongoTopologyClosedError
  );
}

export const notFound: RequestHandler = (req, _res, next) => {
  next(new AppError(404, `No route matches ${req.method} ${req.path}`));
};

/** Turns any error into a status and a message that is safe to send. */
function describe(error: unknown): { status: number; body: ErrorBody } {
  if (error instanceof AppError) {
    return { status: error.statusCode, body: { success: false, message: error.message } };
  }

  if (error instanceof ZodError) {
    const errors = error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message }));
    return { status: 400, body: { success: false, message: "Please check the highlighted fields.", errors } };
  }

  if (error instanceof mongoose.Error.ValidationError) {
    const errors = Object.values(error.errors).map((item) => ({ field: item.path, message: item.message }));
    return { status: 400, body: { success: false, message: "Please check the highlighted fields.", errors } };
  }

  if (error instanceof mongoose.Error.CastError) {
    return { status: 400, body: { success: false, message: `The value for ${error.path} is not valid.` } };
  }

  if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) {
    return { status: 409, body: { success: false, message: "This record already exists." } };
  }

  if (isDatabaseOffline(error)) {
    return {
      status: 503,
      body: { success: false, message: "The service is busy right now. Please try again in a minute." },
    };
  }

  // Errors raised by express.json()
  if (error instanceof Error && "type" in error) {
    if (error.type === "entity.parse.failed") {
      return { status: 400, body: { success: false, message: "The request body is not valid JSON." } };
    }
    if (error.type === "entity.too.large") {
      return { status: 413, body: { success: false, message: "The request is too large." } };
    }
  }

  return { status: 500, body: { success: false, message: "Something went wrong. Please try again." } };
}

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);

  const { status, body } = describe(error);
  // Unexpected details stay in the server log and are never sent to the browser.
  if (isDatabaseOffline(error)) console.error(`MongoDB is not answering. ${explainConnectionError(error)}`);
  else if (status >= 500 && !(error instanceof AppError)) console.error(error);
  res.status(status).json(body);
};
